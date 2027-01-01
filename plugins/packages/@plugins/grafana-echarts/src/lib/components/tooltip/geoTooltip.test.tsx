import { createDataFrame, type DataFrame, FieldType } from '@grafana/data';
import { FrameGeometrySourceMode, type MapLayerOptions } from '@grafana/schema';
import { act, screen } from '@testing-library/react';
import { type EChartsType } from 'echarts';
import { registerGeoChart } from 'lib/echarts/geo/chart';
import { setGeoJsonSource } from 'lib/grafana/geo/geojsonSource';
import { registerTestBasemap } from 'test/geo';
import { clickAt, dispatch, renderTooltipPanel, tooltipText } from 'test/tooltipPointer';
import { type PanelOptions } from 'types';

// The geo tooltip against core Geomap, through the real zrender pointer pipeline and the React overlay.
// Core: https://github.com/grafana/grafana/blob/main/public/app/plugins/panel/geomap/utils/tooltip.ts
// and https://github.com/grafana/grafana/blob/main/public/app/features/visualization/data-hover/DataHoverView.tsx

const LINK_TITLE = 'City link';

/** Two cities with a name, a position and a value. The `value` field has a data link. */
function citiesFrame(): DataFrame {
  const frame = createDataFrame({
    fields: [
      { name: 'name', type: FieldType.string, values: ['Berlin', 'Paris'] },
      { name: 'lat', type: FieldType.number, values: [52.52, 48.8566] },
      { name: 'lon', type: FieldType.number, values: [13.405, 2.3522] },
      { name: 'value', type: FieldType.number, values: [90, 70], config: { unit: 'percent' } },
    ],
  });
  const value = frame.fields[3];
  value.config.links = [{ title: LINK_TITLE, url: 'http://example.com' }];
  // `applyFieldOverrides` cannot resolve links in tests (see `test/panel.tsx`), so the field gives them itself.
  value.getLinks = () => [{ title: LINK_TITLE, href: 'http://example.com', target: '_self', origin: value }];
  return frame;
}

const markersLayer = (extra: Partial<MapLayerOptions> = {}): MapLayerOptions => ({
  type: 'markers',
  name: 'Layer 1',
  location: { mode: FrameGeometrySourceMode.Auto },
  ...extra,
});

/** The panel options of a Europe view with one markers layer. */
const geoOptions = (mode: string, layer: Partial<MapLayerOptions> = {}): Partial<PanelOptions> =>
  ({
    view: { id: 'europe', zoom: 4 },
    layers: [markersLayer(layer)],
    tooltip: { mode },
    legend: { showLegend: false },
  }) as unknown as Partial<PanelOptions>;

async function renderGeoPanel(frame: DataFrame, options: Partial<PanelOptions>) {
  const chart = await renderTooltipPanel({ frames: [frame], seriesType: 'map', family: 'geo', options });
  return { chart, berlin: markerPixel(chart, [13.405, 52.52]) };
}

/** The px position of `[lon, lat]` on the geo component. */
function markerPixel(chart: EChartsType, lonLat: [number, number]): [number, number] {
  const [x, y] = chart.convertToPixel({ geoIndex: 0 }, lonLat) as number[];
  return [x, y];
}

describe('Geo marker tooltip', () => {
  beforeAll(() => {
    registerGeoChart();
    registerTestBasemap();
  });

  it('details mode: a hover shows the layer name, then one row for each field of the marker row', async () => {
    const { chart, berlin } = await renderGeoPanel(citiesFrame(), geoOptions('details'));
    await dispatch(chart, 'mousemove', ...berlin);

    // Core `DataHoverTabs` shows the layer name over the rows of `DataHoverView`.
    expect(tooltipText()).toBe('Layer 1nameBerlinlat52.5lon13.4value90%');
  });

  it('details mode: a click pins the tooltip and shows the data links of the fields', async () => {
    const { chart, berlin } = await renderGeoPanel(citiesFrame(), geoOptions('details'));
    await dispatch(chart, 'mousemove', ...berlin);
    expect(screen.queryByText(LINK_TITLE)).toBeNull();

    await clickAt(chart, ...berlin);
    expect(screen.getByText(LINK_TITLE)).toBeInTheDocument();
  });

  it('none mode: a hover shows nothing, and a click opens the tooltip, as core', async () => {
    const { chart, berlin } = await renderGeoPanel(citiesFrame(), geoOptions('none'));
    await dispatch(chart, 'mousemove', ...berlin);
    expect(tooltipText()).toBe('');

    await clickAt(chart, ...berlin);
    expect(tooltipText()).toContain('Berlin');
    expect(screen.getByText(LINK_TITLE)).toBeInTheDocument();
  });

  it('a layer with tooltip false shows no tooltip on hover or click', async () => {
    const { chart, berlin } = await renderGeoPanel(citiesFrame(), geoOptions('details', { tooltip: false }));
    await dispatch(chart, 'mousemove', ...berlin);
    await clickAt(chart, ...berlin);
    expect(tooltipText()).toBe('');
  });

  // The heatmap series does not react to the mouse: hover targets of the point size give the tooltip.
  const heatmap = (tooltip: boolean) => geoOptions('details', { type: 'heatmap', name: 'Heat', config: {}, tooltip });

  it('heatmap layer: a hover on a point shows the rows of its row', async () => {
    const { chart, berlin } = await renderGeoPanel(citiesFrame(), heatmap(true));
    await dispatch(chart, 'mousemove', ...berlin);
    expect(tooltipText()).toBe('HeatnameBerlinlat52.5lon13.4value90%');
  });

  it('heatmap layer: a point after a point with no hover area shows its own row', async () => {
    const frame = citiesFrame();
    // Berlin has the lowest value, so its weight is 0 and it has no hover target.
    frame.fields[3].values = [70, 90];
    const config = { weight: { field: 'value', min: 0, max: 1 } };
    const { chart, berlin } = await renderGeoPanel(frame, geoOptions('details', { type: 'heatmap', config }));
    await dispatch(chart, 'mousemove', ...berlin);
    expect(tooltipText()).toBe('');

    await dispatch(chart, 'mousemove', ...markerPixel(chart, [2.3522, 48.8566]));
    expect(tooltipText()).toContain('nameParis');
  });

  it('heatmap layer over a markers layer: the marker keeps its tooltip, and the area around it shows the heatmap', async () => {
    const options = {
      ...geoOptions('details'),
      layers: [markersLayer({ name: 'Marks' }), markersLayer({ type: 'heatmap', name: 'Heat', config: {} })],
    } as unknown as Partial<PanelOptions>;
    const { chart, berlin } = await renderGeoPanel(citiesFrame(), options);
    await dispatch(chart, 'mousemove', ...berlin);
    expect(tooltipText()).toContain('MarksnameBerlin');

    // The default marker radius is 5 px. The hover area of the default heatmap point is 11.9 px.
    await dispatch(chart, 'mousemove', berlin[0] + 9, berlin[1]);
    expect(tooltipText()).toContain('HeatnameBerlin');
  });

  it('heatmap layer: tooltip false shows no tooltip on hover or click', async () => {
    const { chart, berlin } = await renderGeoPanel(citiesFrame(), heatmap(false));
    await dispatch(chart, 'mousemove', ...berlin);
    await clickAt(chart, ...berlin);
    expect(tooltipText()).toBe('');
  });

  it('a field with hideFrom.tooltip gives no row', async () => {
    const frame = citiesFrame();
    frame.fields[1].config.custom = { hideFrom: { tooltip: true, viz: false, legend: false } };
    const { chart, berlin } = await renderGeoPanel(frame, geoOptions('details'));
    await dispatch(chart, 'mousemove', ...berlin);

    expect(tooltipText()).toContain('Berlin');
    expect(tooltipText()).not.toContain('52.5');
  });
});

const SHAPES_SRC = 'shapes.geojson';

const feature = (type: string, coordinates: unknown, properties: Record<string, unknown> | null) => ({
  type: 'Feature',
  geometry: { type, coordinates },
  properties,
});

const box = (west: number, south: number, east: number, north: number) => [
  [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ],
];

/** A point in each shape, and a point with no shape. */
const AT = {
  polygon: [13.4, 52.52],
  line: [6, 45],
  point: [20, 47],
  bare: [2, 52],
  empty: [0, 48],
} as const satisfies Record<string, [number, number]>;

const shapes = {
  type: 'FeatureCollection',
  features: [
    // The polygon is around Berlin, the first marker of `citiesFrame`.
    feature('Polygon', box(9, 50, 18, 55), { name: 'Kansas', density: 35.09 }),
    feature(
      'LineString',
      [
        [2, 45],
        [10, 45],
      ],
      { name: 'River' }
    ),
    feature('Point', AT.point, { name: 'Dot' }),
    feature('Polygon', box(0, 51, 4, 53), null),
  ],
};

const shapeLayer = (extra: Partial<MapLayerOptions> = {}): MapLayerOptions => ({
  type: 'geojson',
  name: 'Shapes',
  config: { src: SHAPES_SRC },
  ...extra,
});

async function renderShapes(layers: MapLayerOptions[], mode = 'details') {
  const options = { ...geoOptions(mode), layers } as unknown as Partial<PanelOptions>;
  const frames = [citiesFrame()];
  const chart = await renderTooltipPanel({ frames, seriesType: 'map', family: 'geo', options });
  const at = (lonLat: readonly [number, number]) => markerPixel(chart, [...lonLat]);
  return { chart, at };
}

/** Wait until a hover tooltip that the pointer left is hidden. */
const settleHide = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 250)));

describe('Geo GeoJSON tooltip', () => {
  beforeAll(() => {
    registerGeoChart();
    registerTestBasemap();
    setGeoJsonSource(SHAPES_SRC, shapes);
  });

  it.each([
    ['a polygon', AT.polygon, 'ShapesnameKansasdensity35.09'],
    ['a line', AT.line, 'ShapesnameRiver'],
    ['a point', AT.point, 'ShapesnameDot'],
    ['a feature with no properties', AT.bare, 'Shapes'],
  ])('a hover on %s shows the layer name and the properties', async (_, lonLat, text) => {
    const { chart, at } = await renderShapes([shapeLayer()]);
    await dispatch(chart, 'mousemove', ...at(lonLat));
    expect(tooltipText()).toBe(text);
  });

  it('a hover outside each feature shows nothing', async () => {
    const { chart, at } = await renderShapes([shapeLayer()]);
    await dispatch(chart, 'mousemove', ...at(AT.empty));
    expect(tooltipText()).toBe('');
  });

  it.each([
    ['a polygon', AT.polygon, 'Kansas'],
    ['a line', AT.line, 'River'],
    ['a point', AT.point, 'Dot'],
  ])('a click on %s pins the tooltip', async (_, lonLat, name) => {
    const { chart, at } = await renderShapes([shapeLayer()]);
    await dispatch(chart, 'mousemove', ...at(lonLat));
    await clickAt(chart, ...at(lonLat));
    await dispatch(chart, 'mousemove', ...at(AT.empty));
    await settleHide();

    expect(tooltipText()).toContain(name);
  });

  it('with no click, the tooltip hides when the pointer leaves the feature', async () => {
    const { chart, at } = await renderShapes([shapeLayer()]);
    await dispatch(chart, 'mousemove', ...at(AT.polygon));
    await dispatch(chart, 'mousemove', ...at(AT.empty));
    await settleHide();

    expect(tooltipText()).toBe('');
  });

  it('none mode: a hover shows nothing, and a click opens the tooltip', async () => {
    const { chart, at } = await renderShapes([shapeLayer()], 'none');
    await dispatch(chart, 'mousemove', ...at(AT.polygon));
    expect(tooltipText()).toBe('');

    await clickAt(chart, ...at(AT.polygon));
    expect(tooltipText()).toContain('Kansas');
  });

  it('a layer with tooltip false shows no tooltip on hover or click', async () => {
    const { chart, at } = await renderShapes([shapeLayer({ tooltip: false })]);
    for (const lonLat of [AT.polygon, AT.line, AT.point, AT.bare]) {
      await dispatch(chart, 'mousemove', ...at(lonLat));
      await clickAt(chart, ...at(lonLat));
      expect(tooltipText()).toBe('');
    }
  });

  // A later layer is drawn over an earlier one.
  const orders: Array<[string, (shape: MapLayerOptions, other: MapLayerOptions) => MapLayerOptions[]]> = [
    ['over', (shape, other) => [shape, other]],
    ['below', (shape, other) => [other, shape]],
  ];

  describe.each(orders)('a markers layer %s the shapes', (_, order) => {
    const layers = order(shapeLayer(), markersLayer({ name: 'Marks' }));

    it('shows the tooltip of the marker at the marker, and of the feature around it', async () => {
      const { chart, at } = await renderShapes(layers);
      const [x, y] = at(AT.polygon);
      await dispatch(chart, 'mousemove', x, y);
      expect(tooltipText()).toContain('MarksnameBerlin');
      expect(tooltipText()).not.toContain('Kansas');

      await dispatch(chart, 'mousemove', x + 12, y);
      expect(tooltipText()).toBe('ShapesnameKansasdensity35.09');
    });

    it('pins the tooltip of the marker and of the feature', async () => {
      const { chart, at } = await renderShapes(layers);
      const [x, y] = at(AT.polygon);
      await dispatch(chart, 'mousemove', x, y);
      await clickAt(chart, x, y);
      expect(screen.getByText(LINK_TITLE)).toBeInTheDocument();

      await dispatch(chart, 'mousemove', x + 12, y);
      await clickAt(chart, x + 12, y);
      expect(tooltipText()).toBe('ShapesnameKansasdensity35.09');
    });
  });

  describe.each(orders)('a heatmap layer %s the shapes', (_, order) => {
    it('shows the tooltip of the heatmap point at the point, and of the feature around it', async () => {
      const heat = markersLayer({ type: 'heatmap', name: 'Heat', config: {} });
      const { chart, at } = await renderShapes(order(shapeLayer(), heat));
      const [x, y] = at(AT.polygon);
      await dispatch(chart, 'mousemove', x, y);
      expect(tooltipText()).toContain('HeatnameBerlin');

      await dispatch(chart, 'mousemove', x + 25, y);
      expect(tooltipText()).toContain('Kansas');
    });
  });

  it('a marker below the shapes of a layer with tooltip false keeps its tooltip', async () => {
    const { chart, at } = await renderShapes([markersLayer({ name: 'Marks' }), shapeLayer({ tooltip: false })]);
    await dispatch(chart, 'mousemove', ...at(AT.polygon));
    expect(tooltipText()).toContain('MarksnameBerlin');
  });

  it.each([
    ['with no point below', []],
    ['with a marker below', [markersLayer({ name: 'Marks' })]],
  ])('%s: the top layer of two shape layers gives the tooltip', async (_, below) => {
    const layers = [...below, shapeLayer({ name: 'Lower' }), shapeLayer({ name: 'Upper' })];
    const { chart, at } = await renderShapes(layers);
    await dispatch(chart, 'mousemove', ...at(AT.line));
    expect(tooltipText()).toBe('UppernameRiver');
  });

  it('a layer with tooltip false over a layer with a tooltip does not stop the lower tooltip', async () => {
    const { chart, at } = await renderShapes([shapeLayer(), shapeLayer({ name: 'Upper', tooltip: false })]);
    await dispatch(chart, 'mousemove', ...at(AT.polygon));
    expect(tooltipText()).toBe('ShapesnameKansasdensity35.09');
  });

  it('draws HTML of a property as text, not as part of the page', async () => {
    const html = '<img src="x" onerror="alert(1)"><b>bold</b>';
    const src = 'unsafe.geojson';
    setGeoJsonSource(src, {
      type: 'FeatureCollection',
      features: [feature('Polygon', box(9, 50, 18, 55), { [html]: html })],
    });
    const { chart, at } = await renderShapes([shapeLayer({ name: html, config: { src } })]);
    await dispatch(chart, 'mousemove', ...at(AT.polygon));
    await clickAt(chart, ...at(AT.polygon));

    expect(tooltipText()).toBe(html + html + html);
    expect(document.querySelector('img, b')).toBeNull();
  });

  it('a hover does not change the style of a feature', async () => {
    const { chart, at } = await renderShapes([shapeLayer()]);
    const styles = () =>
      chart
        .getZr()
        .storage.getDisplayList(true)
        .map((el) => JSON.stringify([el.currentStates, (el as unknown as { style: unknown }).style]));
    const before = styles();
    await dispatch(chart, 'mousemove', ...at(AT.polygon));

    expect(tooltipText()).toContain('Kansas');
    expect(styles()).toEqual(before);
  });

  it.each([
    ['with no point below', []],
    ['with a marker below', [markersLayer({ name: 'Marks' })]],
  ])('%s: a drag that starts on a feature pans the map and pins nothing', async (_, below) => {
    const { chart, at } = await renderShapes([...below, shapeLayer()]);
    const [x, y] = at(AT.polygon);
    const start = at(AT.empty);
    await dispatch(chart, 'mousemove', x + 12, y);
    await dispatch(chart, 'mousedown', x + 12, y);
    await dispatch(chart, 'mousemove', x + 52, y);
    await dispatch(chart, 'mouseup', x + 52, y);
    await dispatch(chart, 'click', x + 52, y);

    expect(at(AT.empty)[0] - start[0]).toBeCloseTo(40);
    await dispatch(chart, 'mousemove', ...at(AT.empty));
    await settleHide();
    expect(tooltipText()).toBe('');
  });
});
