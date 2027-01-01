// The panel change handler of the geo panel: a switch from core Geomap keeps "Hide in area".
// https://grafana.com/developers/plugin-tools/how-to-guides/panel-plugins/migration-handler-for-panels
// https://github.com/grafana/scenes/blob/main/packages/scenes/src/components/VizPanel/VizPanel.tsx
import { type FieldConfigSource, type PanelModel } from '@grafana/data';
import { writeFieldConfig } from 'lib/grafana/panelChange/fieldConfigWrite';
import { isObject } from 'lib/grafana/panelChange/objects';

const HIDE_FROM = 'custom.hideFrom';

/**
 * Grafana removes the custom field config in a panel type change. After a change from core Geomap, this puts back
 * `custom.hideFrom` of the overrides and of the defaults. It changes `panel.fieldConfig` in place, as the handler of
 * the cartesian panel (`modules/cartesian/panelChange.ts`). Then the result is the options that the panel has:
 * Scenes draws the panel again only for a result that is not empty, and that render applies the field config.
 */
export function geoPanelChangeHandler(
  panel: PanelModel,
  prevPluginId: string,
  _prevOptions: unknown,
  prevFieldConfig: FieldConfigSource
): Record<string, unknown> {
  if (prevPluginId !== 'geomap') {
    return {};
  }
  const prevCustom: unknown = prevFieldConfig.defaults.custom;
  const hideFrom = isObject(prevCustom) ? prevCustom.hideFrom : undefined;
  // Grafana keeps the standard properties. Of the custom properties of core Geomap, this panel has `hideFrom` only.
  const overrides = prevFieldConfig.overrides.map((rule) => ({
    ...rule,
    properties: rule.properties.filter(({ id }) => !id.startsWith('custom.') || id === HIDE_FROM),
  }));
  const overridden = overrides.some((rule) => rule.properties.some(({ id }) => id === HIDE_FROM));
  if (hideFrom === undefined && !overridden) {
    return {};
  }
  const { defaults } = panel.fieldConfig;
  const custom: unknown = defaults.custom;
  writeFieldConfig(panel, {
    defaults:
      hideFrom === undefined ? defaults : { ...defaults, custom: { ...(isObject(custom) ? custom : {}), hideFrom } },
    overrides,
  });
  return { ...(isObject(panel.options) ? panel.options : {}) };
}
