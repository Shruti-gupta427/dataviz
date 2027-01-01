/**
 * The color mark of a tooltip row, through a real ECharts instance: a color from the value gives a dot after the value
 * in the panels where core does that (`getIndicatorAndPlacement`). Other panels and other color schemes keep the line.
 */
import { createTheme, type DataFrame, dateTime, FieldType, type TimeRange, toDataFrame } from '@grafana/data';
import { TooltipDisplayMode } from '@grafana/schema';
import { seriesTypePath } from 'editor/constants';
import { type SeriesType } from 'editor/types';
import { type ChartContext } from 'lib/echarts/charts/types';
import { init } from 'lib/echarts/echarts';
import { buildPanelChartOption, buildPanelPointerTooltip } from 'lib/echarts/options/panelOption';
import { type TooltipModel } from 'lib/echarts/tooltip/types';
import { applyTestFieldConfig } from 'test/fieldConfig';
import { registerTestFamily } from 'test/registerTestFamily';
import { type PanelOptions } from 'types';

registerTestFamily('cartesian');
registerTestFamily('multivariate');
registerTestFamily('timeline');
registerTestFamily('status-history');
registerTestFamily('heatmap');

const theme = createTheme();
const RED = theme.visualization.getColorByName('red');
const times = [1783137094497, 1783140694497];
const timeRange: TimeRange = {
  from: dateTime(times[0]),
  to: dateTime(1783144294497),
  raw: { from: 'now-2h', to: 'now' },
};

const byThresholds = {
  color: { mode: 'thresholds' },
  thresholds: {
    mode: 'absolute',
    steps: [
      { value: -Infinity, color: 'green' },
      { value: 10, color: 'red' },
    ],
  },
};
const byPalette = { color: { mode: 'palette-classic' } };

const frameOf = (fields: Parameters<typeof toDataFrame>[0]['fields']): DataFrame[] =>
  applyTestFieldConfig([toDataFrame({ fields })]);

const context = (frames: DataFrame[], seriesType: string, mode = TooltipDisplayMode.Single): ChartContext => ({
  frames,
  // The timeline module reads the family for its mode.
  ...(seriesType === 'status-history' && { family: 'status-history' }),
  theme,
  timeZone: 'utc',
  timeRange,
  options: {
    [seriesTypePath]: seriesType,
    mergeValues: false,
    legend: { showLegend: true, displayMode: 'list', placement: 'bottom', calcs: [] },
    tooltip: { mode },
  } as unknown as PanelOptions,
  seriesType: (seriesType === 'state-timeline' || seriesType === 'status-history'
    ? 'custom'
    : seriesType) as SeriesType,
  formatValue: (value) => ({ text: String(value) }),
  replaceVariables: (value: string) => value,
  fieldConfig: { defaults: {}, overrides: [] },
});

/** The tooltip model of a hover of one item. */
function hover(ctx: ChartContext, seriesIndex = 0, dataIndex = 0): TooltipModel {
  const emitted: TooltipModel[] = [];
  const option = buildPanelChartOption(ctx, { isGrafanaLegend: true, tooltipSink: (model) => emitted.push(model) })!;
  const dom = document.createElement('div');
  dom.style.width = '400px';
  dom.style.height = '300px';
  document.body.appendChild(dom);
  const chart = init(dom);
  chart.setOption(option, { notMerge: true });
  chart.dispatchAction({ type: 'showTip', seriesIndex, dataIndex });
  chart.dispose();
  dom.remove();
  return emitted[emitted.length - 1];
}

/** `[label, colorByValue]` of each row that has a color. */
const marks = (model: TooltipModel) =>
  model.rows.filter((row) => row.color != null).map((row) => [row.label, row.colorByValue === true]);

// The last value of `a` is under the threshold, so the series of `a` is green and its first point is red.
const series = () =>
  frameOf([
    { name: 'time', type: FieldType.time, values: times },
    { name: 'a', type: FieldType.number, values: [20, 1], config: byThresholds },
    { name: 'b', type: FieldType.number, values: [3, 4], config: byPalette },
  ]);

describe('color mark of a tooltip row', () => {
  it.each(['line', 'bar', 'scatter'])('marks only the thresholds field of a %s series', (seriesType) => {
    const [a, b] = [0, 1].map((seriesIndex) => hover(context(series(), seriesType), seriesIndex).rows[0]);

    expect(a).toMatchObject({ label: 'a', colorByValue: true, color: RED });
    expect(b.colorByValue).toBeUndefined();
  });

  it('marks a continuous color scheme', () => {
    const frames = frameOf([
      { name: 'time', type: FieldType.time, values: times },
      { name: 'a', type: FieldType.number, values: [1, 2], config: { color: { mode: 'continuous-GrYlRd' } } },
    ]);

    expect(marks(hover(context(frames, 'line')))).toEqual([['a', true]]);
  });

  it('marks the rows of the All tooltip of a time axis, with the color of each hovered value', () => {
    const model = buildPanelPointerTooltip(context(series(), 'line', TooltipDisplayMode.Multi))!(
      times[0],
      0,
      (time) => (time - times[0]) / 1000
    )!;

    expect(marks(model)).toEqual([
      ['a', true],
      ['b', false],
    ]);
    expect(model.rows[0].color).toBe(RED);
  });

  it('marks the count of a histogram', () => {
    const frames = frameOf([{ name: 'v', type: FieldType.number, values: [1, 1, 2], config: byThresholds }]);

    expect(marks(hover(context(frames, 'histogram')))).toEqual([['v', true]]);
  });

  it('marks the rows of a candlestick and keeps the line of a box plot, which core does not have', () => {
    const fields = (names: string[]) =>
      frameOf([
        { name: 'time', type: FieldType.time, values: times },
        ...names.map((name) => ({ name, type: FieldType.number, values: [1, 2], config: byThresholds })),
      ]);

    expect(marks(hover(context(fields(['open', 'high', 'low', 'close']), 'candlestick')))).toEqual(
      expect.arrayContaining([['Open', true]])
    );
    const boxplot = marks(hover(context(fields(['min', 'q1', 'median', 'q3', 'max']), 'boxplot')));
    expect(boxplot).toHaveLength(5);
    expect(boxplot.every(([, byValue]) => byValue === false)).toBe(true);
  });

  it('keeps the line in a radar chart, which core does not have', () => {
    const frames = frameOf([
      { name: 'item', type: FieldType.string, values: ['alpha', 'bravo'] },
      { name: 'speed', type: FieldType.number, values: [80, 60], config: byThresholds },
      { name: 'power', type: FieldType.number, values: [70, 90], config: byThresholds },
      { name: 'range', type: FieldType.number, values: [60, 75], config: byThresholds },
    ]);

    const rows = marks(hover(context(frames, 'radar')));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(([, byValue]) => byValue === false)).toBe(true);
  });

  it.each(['state-timeline', 'status-history'])('marks a lane of a %s by the color scheme of its field', (type) => {
    const frames = frameOf([
      { name: 'time', type: FieldType.time, values: times },
      { name: 'a', type: FieldType.number, values: [20, 1], config: byThresholds },
      { name: 'b', type: FieldType.number, values: [3, 4], config: byPalette },
    ]);

    expect(marks(hover(context(frames, type), 0, 0))).toEqual([['a', true]]);
    const all = buildPanelPointerTooltip(context(frames, type, TooltipDisplayMode.Multi))!(
      times[0],
      0,
      (time) => (time - times[0]) / 1000
    )!;
    expect(marks(all)).toEqual([
      ['a', true],
      ['b', false],
    ]);
  });

  it('marks the value of a heatmap cell, as core', () => {
    const frames = frameOf([
      { name: 'time', type: FieldType.time, values: times },
      { name: '1', type: FieldType.number, values: [5, 6], config: byPalette },
      { name: '2', type: FieldType.number, values: [7, 8], config: byPalette },
    ]);

    expect(marks(hover(context(frames, 'heatmap')))).toEqual([['Value', true]]);
  });
});
