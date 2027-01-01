import { setPlatformAPI } from 'echarts/core';
import { type ChartContext } from 'lib/echarts/charts/types';
import { buildPanelChartOption } from 'lib/echarts/options/panelOption';
import { setGeoJsonSource } from 'lib/grafana/geo/geojsonSource';
import { coordsFrame, geoContext, registerTestBasemap, renderGeo } from 'test/geo';
import { DEFAULT_LAYER_SELECTOR, normalizeCanvasEvents, readCanvasLayer } from 'test/canvas';
import { registerGeoChart } from './chart';

// The layer option `opacity` against core Geomap, which sets it on the OpenLayers layer (`initLayer`). An unset value
// is 1, and the value applies together with the opacity of the style.
// https://github.com/grafana/grafana/blob/main/public/app/plugins/panel/geomap/utils/layers.ts

const size = 256;
const frame = coordsFrame([
  [3, 3],
  [5, 5],
  [7, 4],
]);

setGeoJsonSource('opacity-shapes.geojson', {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [1, 1],
            [9, 1],
            [9, 9],
            [1, 1],
          ],
        ],
      },
    },
    { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [8, 2] } },
  ],
});

const context = (layers: object[]): ChartContext =>
  geoContext([frame], { view: { id: 'coords', lat: 5, lon: 5, zoom: 3 }, layers } as Partial<ChartContext['options']>);

const render = (...layers: object[]) =>
  renderGeo(
    buildPanelChartOption(context(layers), { isGrafanaLegend: true, plotWidth: size, plotHeight: size }) ?? {},
    size,
    size
  );

function drawEvents(...layers: object[]) {
  const { dom, dispose } = render(...layers);
  const events = readCanvasLayer(dom, DEFAULT_LAYER_SELECTOR);
  dispose();
  return events;
}

/** The values of `globalAlpha` of a draw. */
const alphas = (layer: object) =>
  drawEvents(layer).flatMap((e) => (e.type === 'globalAlpha' ? [(e.props as { value: number }).value] : []));

/** The alpha of the pixel that the heatmap writes for one pixel with the summed alpha 128. */
function heatPixelAlpha(layer: object): number | undefined {
  const create = () => document.createElement('canvas');
  let written: number | undefined;
  setPlatformAPI({
    createCanvas: () => {
      const canvas = create();
      // jest-canvas-mock keeps no pixels, so the test gives the pixel that the heatmap reads.
      const context2d = canvas.getContext('2d')!;
      context2d.getImageData = () => new ImageData(new Uint8ClampedArray([0, 0, 0, 128]), 1, 1);
      context2d.putImageData = (image: ImageData) => {
        written = image.data[3];
      };
      return canvas;
    },
  });
  const { dispose } = render(layer);
  dispose();
  setPlatformAPI({ createCanvas: create });
  return written;
}

const route = { type: 'route', name: 'R', location: { mode: 'auto' } };
const geojson = { type: 'geojson', name: 'G', config: { src: 'opacity-shapes.geojson' } };
const heatmap = { type: 'heatmap', name: 'H', location: { mode: 'auto' } };
const markers = { type: 'markers', name: 'M', location: { mode: 'auto' } };

describe('Geo layer opacity', () => {
  beforeAll(() => {
    registerGeoChart();
    registerTestBasemap();
  });

  it.each([
    ['route', route],
    ['route with arrows', { ...route, config: { arrow: 1 } }],
    ['GeoJSON', geojson],
  ])('draws a %s layer at the layer opacity, with 0 as a value', (_name, layer) => {
    expect(alphas(layer)).not.toContain(0.3);
    expect(alphas({ ...layer, opacity: 0.3 })).toContain(0.3);
    // zrender does not paint a shape at 0, so only the basemap stays. The panel does not draw an `xyz` layer.
    const basemap = drawEvents({ type: 'xyz', name: 'none' });
    expect(normalizeCanvasEvents(drawEvents({ ...layer, opacity: 0 }))).toEqual(normalizeCanvasEvents(basemap));
  });

  it('does not paint the hidden copy that gives the tooltip of a GeoJSON layer over a marker', () => {
    const shapes = { ...geojson, opacity: 0.3 };
    // A layer with no tooltip has no hidden copy.
    expect(normalizeCanvasEvents(drawEvents(markers, shapes))).toEqual(
      normalizeCanvasEvents(drawEvents(markers, { ...shapes, tooltip: false }))
    );
  });

  it.each([
    [undefined, 128],
    [1, 128],
    [0.4, 51],
    [0, 0],
  ])('scales the alpha of each heatmap pixel by the layer opacity %p', (opacity, alpha) => {
    expect(heatPixelAlpha({ ...heatmap, opacity })).toBe(alpha);
  });

  it('draws a markers layer the same with a layer opacity: it has only the opacity of its style', () => {
    expect(normalizeCanvasEvents(drawEvents({ ...markers, opacity: 0.3 }))).toEqual(
      normalizeCanvasEvents(drawEvents(markers))
    );
  });
});
