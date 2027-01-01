import { createDataFrame, createTheme, FieldType } from '@grafana/data';
import { getFeatureTooltipRows, getMarkerTooltipRows } from './tooltip';

const theme = createTheme();

describe('getMarkerTooltipRows', () => {
  const frame = createDataFrame({
    fields: [
      { name: 'name', type: FieldType.string, values: ['Berlin', 'Paris'] },
      { name: 'value', type: FieldType.number, values: [90, 70], config: { unit: 'percent', displayName: 'Load' } },
      { name: 'secret', type: FieldType.number, values: [1, 2], config: { custom: { hideFrom: { tooltip: true } } } },
    ],
  });

  it('gives the display name and the display text of each field at the row, as core DataHoverView', () => {
    expect(getMarkerTooltipRows(frame, 1, theme).map(({ label, value }) => ({ label, value }))).toEqual([
      { label: 'name', value: 'Paris' },
      { label: 'Load', value: '70%' },
    ]);
  });

  it('gives the field and the row as the source of each row, for the data links', () => {
    const rows = getMarkerTooltipRows(frame, 1, theme);
    expect(rows.map((row) => row.source)).toEqual([
      { field: frame.fields[0], rowIndex: 1 },
      { field: frame.fields[1], rowIndex: 1 },
    ]);
  });
});

describe('getFeatureTooltipRows', () => {
  it('gives one row for each property, in the order of the file, with the value text of core', () => {
    const properties = { name: 'Kansas', density: 35.09, capital: null, flat: false, empty: '' };
    expect(getFeatureTooltipRows(properties)).toEqual([
      { label: 'name', value: 'Kansas' },
      { label: 'density', value: '35.09' },
      { label: 'capital', value: 'null' },
      { label: 'flat', value: 'false' },
      { label: 'empty', value: '' },
    ]);
  });

  it('gives an object or an array as JSON text', () => {
    expect(getFeatureTooltipRows({ tags: ['a', 'b'], size: { toString: 1 } })).toEqual([
      { label: 'tags', value: '["a","b"]' },
      { label: 'size', value: '{"toString":1}' },
    ]);
  });

  it('gives no row for a property named geometry, as core', () => {
    expect(getFeatureTooltipRows({ geometry: 'flat', name: 'Kansas' })).toEqual([{ label: 'name', value: 'Kansas' }]);
  });
});
