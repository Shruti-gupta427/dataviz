import { type FieldConfigSource, FieldType, toDataFrame } from '@grafana/data';
import { SeriesVisibilityChangeMode } from '@grafana/ui';
import { toggleSeriesVisibilityConfig } from 'lib/grafana/fields/seriesConfig';
import { leRowsFrame } from 'test/heatmapCanvas';
import { dispatch, renderTooltipPanel, tooltipText } from 'test/tooltipPointer';

// A heatmap with a "Requests" line drawn over it, as in issue #1292.
const times: number[] = leRowsFrame.fields[0].values;
const requestsFrame = toDataFrame({
  fields: [
    { name: 'time', type: FieldType.time, values: times },
    { name: 'Requests', type: FieldType.number, values: [100, 200, 300], config: { custom: { seriesType: 'line' } } },
  ],
});

const render = (fieldConfig: FieldConfigSource = { defaults: {}, overrides: [] }) =>
  renderTooltipPanel({
    frames: [leRowsFrame, requestsFrame],
    seriesType: 'heatmap',
    family: 'heatmap',
    fieldConfig,
  });

describe('heatmap with a line on top', () => {
  it('shows the line value when hovering a cell', async () => {
    const chart = await render();
    const [x, y] = chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, [(times[1] + times[2]) / 2, 1.5]);
    await dispatch(chart, 'mousemove', x, y);
    expect(tooltipText()).toContain('Requests200');
  });

  it('keeps the cells and the line after a click on the legend', async () => {
    // This is the config that a plain click on "Requests" saves.
    const clicked = toggleSeriesVisibilityConfig(
      { defaults: {}, overrides: [] },
      'Requests',
      SeriesVisibilityChangeMode.ToggleSelection,
      ['Requests']
    );
    const chart = await render(clicked);
    const series = chart.getOption().series as Array<{ type: string }>;
    expect(series.map(({ type }) => type)).toEqual(expect.arrayContaining(['custom', 'line']));
  });
});
