import { FieldType, LoadingState, type PanelData, toDataFrame } from '@grafana/data';
import { fireEvent, render as renderPanel, screen } from '@testing-library/react';
import React from 'react';
import { type ChartFamily } from 'lib/echarts/charts/autoSeriesType';
import { getInstanceByDom } from 'lib/echarts/echarts';
import { defaultTimeRange, getAxisCanvasEvents, getComponent, height, renderWithGrafana } from 'test/panel';
import {
  type BarRect,
  barRects,
  barTexts,
  type CanvasEvent,
  renderStatusHistory,
  statusGridFrame,
  stringsFrame,
  timelineCanvasOptions,
} from 'test/timelineCanvas';
import { dragXAxis } from 'test/xAxisDrag';
import { type PanelOptions } from 'types';

// Status history core-parity claims, stated as counts and as differences between two
// renders. No baselines here: the drawn geometry is pinned next door in
// `status-history.canvas.test.tsx`. See `test/timelineCanvas.tsx` for the fixtures.

jest.mock('@grafana/runtime', () => ({
  ...jest.requireActual('@grafana/runtime'),
  PanelDataErrorView: (props: { message?: string }) => <div data-testid="panel-data-error-view">{props.message}</div>,
}));

const render = async (...args: Parameters<typeof renderStatusHistory>) =>
  (await renderStatusHistory(...args)).seriesEvents;
const cells = async (...args: Parameters<typeof renderStatusHistory>) => barRects(await render(...args));
const centre = (rect: BarRect) => rect.x + rect.width / 2;

describe('status history cells', () => {
  it('draws one cell per sample and never merges, even with mergeValues on', async () => {
    // Two lanes of nine rows, less one null: 17 samples. The state timeline merges them into fewer bars.
    expect(await cells([stringsFrame()], { mergeValues: true })).toHaveLength(17);
  });

  it('draws narrower cells with a lower colWidth, on the same centres', async () => {
    const wide = await cells([statusGridFrame()], { colWidth: 0.9 });
    const narrow = await cells([statusGridFrame()], { colWidth: 0.5 });
    expect(narrow).toHaveLength(wide.length);
    narrow.forEach((rect, i) => {
      expect(rect.width).toBeLessThan(wide[i].width);
      expect(Math.abs(centre(rect) - centre(wide[i]))).toBeLessThanOrEqual(1);
    });
  });

  it('draws every cell at the same width: the half-interval axis padding keeps the edge cells whole', async () => {
    const widths = new Set((await cells([statusGridFrame()])).map((rect) => rect.width));
    expect(widths.size).toBe(1);
  });

  it('centres the value text on each cell', async () => {
    const events = await render([statusGridFrame()], { colWidth: 0.9 });
    const texts = events.filter((event) => event.type === 'fillText');
    const rects = barRects(events);
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      // zrender draws text at 0,0 and moves it with the canvas transform.
      const x = Number((text as { transform?: number[] }).transform?.[4]);
      expect(rects.some((rect) => Math.abs(centre(rect) - x) <= 1)).toBe(true);
    }
  });

  it('draws the value text of each sample, not merged step labels', async () => {
    expect(barTexts(await render([statusGridFrame()]))).toContain('65');
  });
});

/** The status grid with each sample 7 minutes later, so no sample is on a round time. */
const offsetGridFrame = () => {
  const frame = statusGridFrame();
  const fields = frame.fields.map((field) =>
    field.type === FieldType.time ? { ...field, values: field.values.map((time) => time + 7 * 60 * 1000) } : field
  );
  return toDataFrame({ fields });
};

describe('status history x-axis labels', () => {
  /** The centre in px of each time label. */
  const timeLabels = (events: CanvasEvent[]) =>
    events
      .filter((event) => event.type === 'fillText' && /^\d\d:\d\d$/.test(String(event.props?.text)))
      .map((event) => Number((event as { transform?: number[] }).transform?.[4]));

  it('puts each label under the centre of a cell, for samples that are not on round times (#1325)', async () => {
    const { seriesEvents, axisEvents } = await renderStatusHistory([offsetGridFrame()]);
    const centres = barRects(seriesEvents).map(centre);
    const labels = timeLabels(axisEvents);
    expect(labels.length).toBeGreaterThan(2);
    labels.forEach((x) => expect(Math.min(...centres.map((cell) => Math.abs(cell - x)))).toBeLessThanOrEqual(1));
  });

  it('keeps the labels on the samples after a pan of the x axis', () => {
    const { container, unmount } = renderPanel(
      getComponent([offsetGridFrame()], 'custom', timelineCanvasOptions(), undefined, undefined, 'status-history')
    );
    const chart = getInstanceByDom(container.querySelector<HTMLElement>('[_echarts_instance_]')!)!;
    dragXAxis(chart, 60, height);
    const [xAxis] = chart.getOption().xAxis as Array<{ min: number; axisLabel: { customValues: number[] } }>;
    unmount();

    const samples: number[] = offsetGridFrame().fields[0].values;
    expect(xAxis.min).toBeLessThan(defaultTimeRange.from.valueOf());
    expect(xAxis.axisLabel.customValues.length).toBeGreaterThan(1);
    xAxis.axisLabel.customValues.forEach((value) => expect(samples).toContain(value));
  });
});

describe('status history pages', () => {
  it('shows the lanes of the selected page after a change of page', async () => {
    const { container } = renderPanel(
      getComponent(
        [statusGridFrame()],
        'custom',
        timelineCanvasOptions({ perPage: 2 }),
        undefined,
        undefined,
        'status-history'
      )
    );
    const laneNames = async () =>
      barTexts((await getAxisCanvasEvents(container)).axisEvents).filter((text) =>
        ['api', 'db', 'cache'].includes(text)
      );
    expect(await laneNames()).toEqual(expect.arrayContaining(['api', 'db']));
    expect(await laneNames()).not.toContain('cache');
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(await laneNames()).toEqual(['cache']);
  });
});

/** One number lane of `rows` samples, one for each `step` milliseconds from the start of the time range. */
const samples = (rows: number, { name = 'api', step = 1000, custom = {} } = {}) =>
  toDataFrame({
    fields: [
      {
        name: 'time',
        type: FieldType.time,
        values: Array.from({ length: rows }, (_, i) => defaultTimeRange.from.valueOf() + i * step),
      },
      { name, type: FieldType.number, values: Array(rows).fill(1), config: { custom } },
    ],
  });

interface Grid {
  width?: number;
  options?: Partial<PanelOptions>;
  data?: Partial<PanelData>;
  family?: ChartFamily;
}

/** The panel is 400 px wide, so the limit of the status history is 200 rows. */
const grid = (
  frames: Parameters<typeof getComponent>[0],
  { width = 400, options, data, family = 'status-history' }: Grid = {}
) => getComponent(frames, 'custom', timelineCanvasOptions(options), data, { width }, family);

const tooManyPoints = (count: number) =>
  `Too many points to visualize properly.\nUpdate the query to return fewer points.\n(${count} points received)`;

const message = () => screen.queryByTestId('panel-data-error-view')?.textContent;

const drawnCells = async (container: HTMLElement) =>
  barRects((await getAxisCanvasEvents(container)).seriesEvents).length;

describe('status history with too many points', () => {
  it.each([199, 200])('draws %i samples in a panel 400 px wide', async (rows) => {
    const { container } = renderWithGrafana(grid([samples(rows)]));
    expect(message()).toBeUndefined();
    expect(await drawnCells(container)).toBe(rows);
  });

  it('shows the message of core and no chart above one sample for each two pixels', () => {
    const { container } = renderWithGrafana(grid([samples(201)]));
    expect(message()).toBe(tooManyPoints(201));
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('draws the chart again when the panel becomes wide enough', async () => {
    const frames = [samples(201)];
    const { container, rerender } = renderWithGrafana(grid(frames));
    expect(message()).toBe(tooManyPoints(201));
    rerender(grid(frames, { width: 402 }));
    expect(message()).toBeUndefined();
    expect(await drawnCells(container)).toBe(201);
    rerender(grid(frames));
    expect(message()).toBe(tooManyPoints(201));
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('keeps the message while the query loads, and with a query error', () => {
    const frames = [samples(201)];
    const { rerender } = renderWithGrafana(grid(frames, { data: { state: LoadingState.Loading } }));
    expect(message()).toBe(tooManyPoints(201));
    rerender(grid(frames, { data: { state: LoadingState.Error, errors: [{ message: 'timeout' }] } }));
    expect(message()).toBe(tooManyPoints(201));
  });

  it('counts the rows of the first frame of the page', async () => {
    const { container } = renderWithGrafana(
      grid([samples(201), samples(9, { name: 'db' })], { options: { perPage: 1 } })
    );
    expect(message()).toBe(tooManyPoints(201));
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(message()).toBeUndefined();
    expect(await drawnCells(container)).toBe(9);
  });

  it('counts the rows that "Disconnect values" adds', () => {
    // 150 samples, one a minute. Each gap over 30 s gets a null row, also the time after the last sample.
    renderWithGrafana(grid([samples(150, { step: 60_000, custom: { insertNulls: 30_000 } })]));
    expect(message()).toBe(tooManyPoints(360));
  });

  it('shows no message in a panel with no width', () => {
    renderWithGrafana(grid([samples(9)], { width: 0 }));
    expect(message()).toBeUndefined();
  });

  it('does not limit the samples of the state timeline', async () => {
    const { container } = renderWithGrafana(grid([samples(201)], { family: 'timeline' }));
    expect(message()).toBeUndefined();
    expect(await drawnCells(container)).toBeGreaterThan(0);
  });
});
