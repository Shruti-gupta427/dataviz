import { dateTime, type TimeRange } from '@grafana/data';
import { getEdgeLabels, getTimeXTicks } from 'lib/echarts/axes/timeXTicks';

const range = (fromMs: number, toMs: number): TimeRange => {
  const from = dateTime(fromMs);
  const to = dateTime(toMs);
  return { from, to, raw: { from, to } };
};
const sixHours = range(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 1, 6));

describe('getTimeXTicks', () => {
  it('formats the labels in the dashboard time zone and hides labels that overlap', () => {
    const ticks = getTimeXTicks(sixHours, 'utc', undefined);
    expect(ticks.axisLabel.hideOverlap).toBe(true);
    expect(ticks.axisLabel.formatter(Date.UTC(2026, 0, 1, 3))).toBe('03:00');
  });

  it('lets ECharts place the ticks before the plot width is known', () => {
    const ticks = getTimeXTicks(sixHours, 'utc', undefined);
    expect(ticks).not.toHaveProperty('axisTick');
    expect(ticks.axisLabel).not.toHaveProperty('customValues');
  });

  it('gives the ticks and the labels one tick list (#1085)', () => {
    const ticks = getTimeXTicks(sixHours, 'utc', 600);
    expect(ticks.axisTick?.customValues.length).toBeGreaterThan(1);
    expect(ticks.axisLabel).toHaveProperty('customValues', ticks.axisTick?.customValues);
  });

  it.each([
    ['5 minutes', 5 * 60 * 1000, 60 * 1000],
    ['7 days', 7 * 24 * 60 * 60 * 1000, 24 * 60 * 60 * 1000],
  ])('gives no two labels the same text on a wide plot of %s', (_, span, step) => {
    const from = Date.UTC(2026, 0, 1);
    const values = getTimeXTicks(range(from, from + span), 'utc', 4000).axisTick!.customValues;
    values.slice(1).forEach((value, i) => expect(value - values[i]).toBeGreaterThanOrEqual(step));
  });

  it('gives a narrow plot fewer ticks than a wide plot', () => {
    const count = (width: number) => getTimeXTicks(sixHours, 'utc', width).axisTick!.customValues.length;
    expect(count(1200)).toBeGreaterThan(count(200));
  });
});

describe('getTimeXTicks on sample times', () => {
  const MINUTE = 60 * 1000;
  const start = Date.UTC(2026, 0, 1, 0, 5);
  /** Samples from 00:05, one for each `step` minutes. */
  const samplesOf = (count: number, step: number) => Array.from({ length: count }, (_, i) => start + i * step * MINUTE);
  const ticksOf = (times: number[], timeRange: TimeRange, width: number, axisRange?: { min: number; max: number }) => {
    const { axisTick, axisLabel } = getTimeXTicks(timeRange, 'utc', width, { times, axisRange });
    return { values: axisTick?.customValues ?? [], axisLabel };
  };
  const oneHour = range(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 1, 1));

  it('puts a tick and a label on each sample when there is space', () => {
    const times = samplesOf(6, 10);
    const { values, axisLabel } = ticksOf(times, oneHour, 1200);
    expect(values).toEqual(times);
    expect(axisLabel).toHaveProperty('customValues', times);
    expect(values.map(axisLabel.formatter)).toEqual(['00:05', '00:15', '00:25', '00:35', '00:45', '00:55']);
  });

  it('skips samples at a regular step in a narrow plot, from the first sample', () => {
    const times = samplesOf(6, 10);
    // 240 px for one hour: a label needs about 13 minutes. The step is 15 minutes, so each second sample has a tick.
    expect(ticksOf(times, oneHour, 240).values).toEqual([times[0], times[2], times[4]]);
  });

  it('gives no tick to a sample out of the range', () => {
    const times = samplesOf(12, 10);
    expect(ticksOf(times, oneHour, 1200).values).toEqual(times.slice(0, 6));
  });

  it('shows the date and the time from more than one day to one week, as core', () => {
    const times = samplesOf(12, 6 * 60);
    const { values, axisLabel } = ticksOf(times, range(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 4)), 2000);
    expect(values).toEqual(times);
    expect(values.slice(0, 2).map(axisLabel.formatter)).toEqual(['01/01 00:05', '01/01 06:05']);
  });

  it('keeps one time of the day when hourly samples have daily ticks', () => {
    const { values } = ticksOf(samplesOf(14 * 24, 60), range(Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 15)), 1200);
    expect(new Set(values.map((value) => (value - start) % (24 * 60 * MINUTE)))).toEqual(new Set([0]));
    expect(values.length).toBeGreaterThan(5);
  });

  it('leaves out a tick that is too near the tick before it, for samples at irregular times', () => {
    const [a, b, c] = [start, start + 20 * MINUTE, start + 21 * MINUTE];
    expect(ticksOf([a, b, c, start + 45 * MINUTE], oneHour, 600).values).toEqual([a, b, start + 45 * MINUTE]);
  });

  it('gives no two labels the same text', () => {
    // Samples each 30 seconds with `HH:mm` labels.
    const { values, axisLabel } = ticksOf(samplesOf(10, 0.5), range(start, start + 5 * MINUTE), 4000);
    const labels = values.map(axisLabel.formatter);
    expect(labels).toHaveLength(5);
    expect(new Set(labels).size).toBe(5);
  });

  it('keeps the edge labels when the axis has space for them outside the samples', () => {
    const times = samplesOf(7, 10);
    const hour = range(times[0], times[6]);
    const padded = { min: times[0] - 5 * MINUTE, max: times[6] + 5 * MINUTE };
    expect(ticksOf(times, hour, 1200, padded).axisLabel).not.toHaveProperty('showMinLabel');
    expect(ticksOf(times, hour, 1200).axisLabel).toHaveProperty('showMinLabel', false);
  });

  it('gives a tick to a single sample', () => {
    expect(ticksOf([start], oneHour, 600).values).toEqual([start]);
  });
});

describe('getEdgeLabels', () => {
  it('keeps the label of a single tick', () => {
    expect(getEdgeLabels(1, true, true)).toEqual({});
  });

  it('keeps the first label of 2 ticks near both edges', () => {
    expect(getEdgeLabels(2, true, true)).toEqual({ showMaxLabel: false });
  });

  it('hides the labels near the edges of more ticks', () => {
    expect(getEdgeLabels(5, true, true)).toEqual({ showMinLabel: false, showMaxLabel: false });
    expect(getEdgeLabels(5, false, false)).toEqual({});
  });
});
