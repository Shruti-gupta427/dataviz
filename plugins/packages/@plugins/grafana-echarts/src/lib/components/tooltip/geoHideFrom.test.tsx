import 'test/standardRegistries';
import {
  applyFieldOverrides,
  createDataFrame,
  createTheme,
  type DataFrame,
  type FieldConfigSource,
  FieldType,
  filterFieldConfigOverrides,
  getPanelOptionsWithDefaults,
  isStandardFieldProp,
  type PanelModel,
} from '@grafana/data';
import { FrameGeometrySourceMode, type MapLayerOptions } from '@grafana/schema';
import { cleanup, screen } from '@testing-library/react';
import { type EChartsType } from 'echarts';
import { registerGeoChart } from 'lib/echarts/geo/chart';
import { plugin } from 'modules/geo/module';
import { registerTestBasemap } from 'test/geo';
import { clickAt, dispatch, renderTooltipPanel, tooltipText } from 'test/tooltipPointer';
import { type PanelOptions } from 'types';

// "Hide in area" of the geo panel. The overrides go through the field registry of the module itself, because
// Grafana applies only a registered property. The test registry of `renderTooltipPanel` is not enough for this.
// Core: https://github.com/grafana/grafana/blob/main/public/app/features/visualization/data-hover/DataHoverView.tsx

const LINK_TITLE = 'City link';

/** Two cities with a name, a position and a value. The `value` field has a data link. */
function citiesFrame(): DataFrame {
  const frame = createDataFrame({
    fields: [
      { name: 'name', type: FieldType.string, values: ['Berlin', 'Paris'] },
      { name: 'lat', type: FieldType.number, values: [52.52, 48.8566] },
      { name: 'lon', type: FieldType.number, values: [13.405, 2.3522] },
      { name: 'value', type: FieldType.number, values: [90, 70] },
    ],
  });
  const value = frame.fields[3];
  value.config.links = [{ title: LINK_TITLE, url: 'http://example.com' }];
  value.getLinks = () => [{ title: LINK_TITLE, href: 'http://example.com', target: '_self', origin: value }];
  return frame;
}

type Area = 'tooltip' | 'viz' | 'legend';

/** A saved "Fields with name" override of each name, with one area set. */
const hide = (area: Area, ...names: string[]): FieldConfigSource => ({
  defaults: {},
  overrides: names.map((name) => ({
    matcher: { id: 'byName', options: name },
    properties: [{ id: 'custom.hideFrom', value: { tooltip: false, viz: false, legend: false, [area]: true } }],
  })),
});

/** The frame as Grafana gives it to the geo panel for a saved field config. */
const applied = (fieldConfig: FieldConfigSource): DataFrame =>
  applyFieldOverrides({
    data: [citiesFrame()],
    fieldConfig,
    fieldConfigRegistry: plugin.fieldConfigRegistry,
    replaceVariables: (value) => value,
    theme: createTheme(),
    timeZone: 'utc',
  })[0];

const geoOptions = (layer: Partial<MapLayerOptions> = {}): Partial<PanelOptions> =>
  ({
    view: { id: 'europe', zoom: 4 },
    layers: [{ type: 'markers', name: 'Marks', location: { mode: FrameGeometrySourceMode.Auto }, ...layer }],
    tooltip: { mode: 'details' },
  }) as unknown as Partial<PanelOptions>;

/** A saved field config as Grafana loads it: with no override of a property that the panel does not register. */
const loaded = (saved: FieldConfigSource): FieldConfigSource =>
  getPanelOptionsWithDefaults({ plugin, currentOptions: {}, currentFieldConfig: saved, isAfterPluginChange: false })
    .fieldConfig;

const renderGeo = (saved: FieldConfigSource, layer: Partial<MapLayerOptions> = {}) => {
  const fieldConfig = loaded(saved);
  return renderTooltipPanel({
    frames: [applied(fieldConfig)],
    seriesType: 'map',
    family: 'geo',
    options: geoOptions(layer),
    // The panel gets the field config too, as in Grafana: the shared option builder reads the overrides.
    fieldConfig,
  });
};

const berlin = (chart: EChartsType): [number, number] => {
  const [x, y] = chart.convertToPixel({ geoIndex: 0 }, [13.405, 52.52]) as number[];
  return [x, y];
};

const heatmap: Partial<MapLayerOptions> = { type: 'heatmap', name: 'Heat', config: {} };

describe('Geo "Hide in area"', () => {
  beforeAll(() => {
    registerGeoChart();
    registerTestBasemap();
  });

  it('the panel has the option of core Geomap, with the core path and defaults, for overrides only', () => {
    expect(plugin.fieldConfigRegistry.get('custom.hideFrom')).toMatchObject({
      name: 'Hide in area',
      path: 'hideFrom',
      category: ['Series'],
      defaultValue: { tooltip: false, viz: false, legend: false },
      hideFromDefaults: true,
    });
  });

  it.each([
    ['marker', {}, 'Marks'],
    ['heatmap', heatmap, 'Heat'],
  ])('a field with Tooltip set has no row in the %s tooltip', async (_, layer, header) => {
    const chart = await renderGeo(hide('tooltip', 'lat'), layer as Partial<MapLayerOptions>);
    await dispatch(chart, 'mousemove', ...berlin(chart));

    expect(tooltipText()).toBe(`${header}nameBerlinlon13.4value90`);
  });

  it('a hidden field gives no data link in the pinned tooltip, as core', async () => {
    const chart = await renderGeo(hide('tooltip', 'value'));
    await dispatch(chart, 'mousemove', ...berlin(chart));
    await clickAt(chart, ...berlin(chart));

    expect(tooltipText()).toContain('nameBerlin');
    expect(screen.queryByText(LINK_TITLE)).toBeNull();
  });

  it('hidden position fields still place the marker, and each field hidden leaves the layer name, as core', async () => {
    const chart = await renderGeo(hide('tooltip', 'name', 'lat', 'lon', 'value'));
    await dispatch(chart, 'mousemove', ...berlin(chart));

    expect(tooltipText()).toBe('Marks');
  });

  it('a saved setting of core Geomap stays after a change to this panel', async () => {
    const saved = hide('tooltip', 'lat');
    // Grafana removes the custom field config in a type change, then it calls the handler of the new panel:
    // https://github.com/grafana/grafana/blob/main/public/app/features/dashboard-scene/panel-edit/PanelOptionsPane.tsx
    const panel: PanelModel = {
      id: 1,
      type: 'grafana-echartsgeo-panel',
      options: {},
      fieldConfig: { defaults: {}, overrides: filterFieldConfigOverrides(saved.overrides, isStandardFieldProp) },
    };
    plugin.onPanelTypeChanged!(panel, 'geomap', {}, saved);
    const chart = await renderGeo(panel.fieldConfig);
    await dispatch(chart, 'mousemove', ...berlin(chart));

    expect(tooltipText()).toBe('MarksnameBerlinlon13.4value90');
  });

  /** The series of the chart: each marker with its position and its color. */
  const drawnSeries = (chart: EChartsType) => JSON.stringify(chart.getOption().series);

  it.each<Area>(['viz', 'legend'])('%s changes nothing, as core Geomap', async (area) => {
    const color = { style: { color: { field: 'value', fixed: 'dark-green' } } };
    const plain = drawnSeries(await renderGeo({ defaults: {}, overrides: [] }, { config: color }));
    cleanup();
    const chart = await renderGeo(hide(area, 'name', 'lat', 'lon', 'value'), { config: color });
    await dispatch(chart, 'mousemove', ...berlin(chart));

    expect(tooltipText()).toBe('MarksnameBerlinlat52.5lon13.4value90');
    expect(drawnSeries(chart)).toBe(plain);
  });
});
