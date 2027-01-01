import { type FieldConfigSource, type PanelModel } from '@grafana/data';
import { takeChangedFieldConfig } from 'lib/grafana/panelChange/fieldConfigWrite';
import { geoPanelChangeHandler } from './panelChange';

const hideFrom = { tooltip: true, viz: false, legend: false };
const unit = { id: 'unit', value: 'percent' };
const matcher = { id: 'byName', options: 'value' };

/** The field config of a core Geomap panel. */
const geomap = (): FieldConfigSource => ({
  defaults: { unit: 'short' },
  overrides: [
    {
      matcher,
      properties: [unit, { id: 'custom.hideFrom', value: hideFrom }, { id: 'custom.other', value: 1 }],
    },
  ],
});

/** The panel as Grafana gives it to the handler: the custom field config is already removed. */
const panel = (): PanelModel => ({
  id: 1,
  type: 'grafana-echartsgeo-panel',
  options: { tooltip: { mode: 'details' } },
  fieldConfig: { defaults: { unit: 'short', custom: {} }, overrides: [{ matcher, properties: [unit] }] },
});

describe('geoPanelChangeHandler', () => {
  it('puts back "Hide in area" of an override after a change from core Geomap', () => {
    const target = panel();
    const state = target.fieldConfig;

    // Scenes draws the panel again, and applies the write, only for a result that is not empty:
    // https://github.com/grafana/scenes/blob/main/packages/scenes/src/components/VizPanel/VizPanel.tsx
    expect(geoPanelChangeHandler(target, 'geomap', {}, geomap())).toEqual({ tooltip: { mode: 'details' } });

    // Scenes keeps its own field config object, so the handler changes it in place.
    expect(target.fieldConfig).toBe(state);
    // The panel component applies only a write that the handler recorded.
    expect(takeChangedFieldConfig(target.fieldConfig)).toBe(true);
    expect(target.fieldConfig).toEqual({
      defaults: { unit: 'short', custom: {} },
      overrides: [{ matcher, properties: [unit, { id: 'custom.hideFrom', value: hideFrom }] }],
    });
  });

  it('puts back "Hide in area" of the defaults of a saved dashboard', () => {
    const target = panel();
    geoPanelChangeHandler(target, 'geomap', {}, { defaults: { custom: { hideFrom } }, overrides: [] });

    expect(target.fieldConfig.defaults).toEqual({ unit: 'short', custom: { hideFrom } });
  });

  it.each([
    ['another panel type', 'timeseries', geomap()],
    ['core Geomap with no such setting', 'geomap', { defaults: {}, overrides: [{ matcher, properties: [unit] }] }],
  ])('changes nothing for %s', (_, prevPluginId, prevFieldConfig) => {
    const target = panel();

    expect(geoPanelChangeHandler(target, prevPluginId, {}, prevFieldConfig)).toEqual({});
    expect(target.fieldConfig).toEqual(panel().fieldConfig);
    expect(takeChangedFieldConfig(target.fieldConfig)).toBe(false);
  });
});
