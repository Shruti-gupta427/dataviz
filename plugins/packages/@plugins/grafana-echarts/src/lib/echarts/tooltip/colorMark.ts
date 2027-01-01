import { type Field, getFieldColorModeForField } from '@grafana/data';
import { type TooltipRow, type TooltipSource } from './types';

/**
 * Whether the color of a field comes from its value, for example From thresholds. This is the test of core
 * `getIndicatorAndPlacement`, which `@grafana/ui` does not export.
 * https://github.com/grafana/grafana/blob/main/packages/grafana-ui/src/components/VizTooltip/utils.ts
 */
export const isColorByValue = (field: Field): boolean => getFieldColorModeForField(field).isByValue === true;

/**
 * The color mark of the row of a series, as core `getFieldDisplayItems`: with a color scheme by value, the mark has
 * the color of the hovered value. Nothing for other rows.
 */
export function valueColorMark(
  source: TooltipSource | undefined
): Pick<TooltipRow, 'color' | 'colorByValue'> | undefined {
  if (!source || !isColorByValue(source.field)) {
    return undefined;
  }
  const color = source.field.display?.(source.field.values[source.rowIndex]).color;
  return { colorByValue: true, ...(color != null && { color }) };
}
