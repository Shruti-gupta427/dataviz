import { render, screen } from '@testing-library/react';
import React from 'react';
import { TooltipRows } from './TooltipRows';

const draw = (isPinned: boolean) =>
  render(
    <TooltipRows
      rows={[
        { label: 'From value', value: '20', color: '#ff0000', colorByValue: true },
        { label: 'By series', value: '4', color: '#00ff00' },
      ]}
      activeSeriesIndex={null}
      isPinned={isPinned}
      scrollable={false}
    />
  );

/** The two places of a color mark in a row: the first element of the row, and the element after the value. */
const marksOf = (label: string, value: string) => {
  const shown = screen.getByText(value);
  // The row holds an optional mark, the label and the value, in this order.
  const first = shown.parentElement?.parentElement?.firstElementChild;
  return { before: first?.textContent === label ? null : first, after: shown.nextElementSibling };
};

describe('color mark of a tooltip row', () => {
  it.each([false, true])('draws a dot after the value, or a line before the label (pinned: %s)', (isPinned) => {
    draw(isPinned);

    const fromValue = marksOf('From value', '20');
    expect(fromValue.before).toBeNull();
    expect(fromValue.after).toHaveStyle({ width: '12px', height: '12px', backgroundColor: '#ff0000' });

    const bySeries = marksOf('By series', '4');
    expect(bySeries.before).not.toBeNull();
    expect(bySeries.after).toBeNull();
  });
});
