import { type DataFrame, type Field, DataFrameType, FieldType } from '@grafana/data';

// Grafana records the executed PromQL on range-query frames. Only accept a direct
// sum of bucket rates: arithmetic on the result can change its bucket semantics.
export function classicBucketMetric(frame: DataFrame): string | undefined {
  const name = frame.fields[1]?.labels?.__name__;
  if (name) {
    return name.endsWith('_bucket') ? name : undefined;
  }
  const expr = frame.meta?.executedQueryString?.split('\n')[0];
  return expr?.match(
    /^Expr:\s*sum\s+by\s*\(\s*le\s*\)\s*\(\s*rate\s*\(\s*([a-zA-Z_:][a-zA-Z0-9_:]*_bucket)\s*\[[0-9a-z]+\]\s*\)\s*\)\s*$/
  )?.[1];
}

/** Convert one Prometheus cumulative histogram to heatmap rows, aligned by timestamp. */
export function classicHistogramRows(frames: DataFrame[]): DataFrame[] {
  if (frames.length < 2) {
    return frames;
  }
  // Prometheus puts the executed query on the first frame of the result.
  const metric = classicBucketMetric(frames[0]);
  if (!metric) {
    return frames;
  }
  const buckets: Array<{ bound: number; count: Field; samples: Map<number, number | null> }> = [];
  const bounds = new Set<number>();
  let family: string | undefined;
  for (const frame of frames) {
    const [time, count] = frame.fields;
    if (
      frame.meta?.type !== DataFrameType.TimeSeriesMulti ||
      frame.fields.length !== 2 ||
      time.type !== FieldType.time ||
      count.type !== FieldType.number
    ) {
      return frames;
    }
    const { le, ...labels } = count.labels ?? {};
    const bound = le === '+Inf' ? Infinity : Number(le);
    const key = JSON.stringify([frame.refId, Object.entries(labels).sort()]);
    if (
      (labels.__name__ !== undefined && labels.__name__ !== metric) ||
      !le ||
      (le !== '+Inf' && !Number.isFinite(bound)) ||
      bounds.has(bound) ||
      (family !== undefined && family !== key)
    ) {
      return frames;
    }
    family = key;
    bounds.add(bound);
    const samples = new Map<number, number | null>();
    for (let i = 0; i < frame.length; i++) {
      const timestamp: unknown = time.values[i];
      const value: unknown = count.values[i];
      if (typeof timestamp === 'number') {
        samples.set(timestamp, typeof value === 'number' && Number.isFinite(value) ? value : null);
      }
    }
    buckets.push({ bound, count, samples });
  }
  if (!bounds.has(Infinity)) {
    return frames;
  }
  buckets.sort((a, b) => a.bound - b.bound);
  const times = new Set<number>();
  for (const { samples } of buckets) {
    for (const t of samples.keys()) {
      times.add(t);
    }
  }
  const values = Array.from(times).sort((a, b) => a - b);
  const first = frames[0];
  const fields = buckets.map(({ count, samples }, index) => ({
    ...count,
    values: values.map((time) => {
      const cumulative = samples.get(time);
      const lower = index === 0 ? 0 : buckets[index - 1].samples.get(time);
      return cumulative == null || lower == null ? null : cumulative - lower;
    }),
  }));
  return [
    {
      ...first,
      length: values.length,
      meta: { ...first.meta, type: DataFrameType.HeatmapRows },
      fields: [{ ...first.fields[0], values }, ...fields],
    },
  ];
}
