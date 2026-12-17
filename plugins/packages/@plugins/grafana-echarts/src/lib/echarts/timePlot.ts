import { timeAtPixel } from 'lib/echarts/annotationGestures';
import { type EChartsType } from 'lib/echarts/echarts';
import { AXIS_PADDING } from 'lib/echarts/options/stream';
import { getSingleAxisRects, type Rect, toWholePixels } from 'lib/echarts/plotArea';
import { readGridRect } from 'lib/echarts/touchNav';

export interface TimePlot {
  rect: Rect;
  timeToX: (time: number) => number;
  timeAt: (x: number, y: number) => number | null;
}

export function readTimePlot(chart: EChartsType): TimePlot | null {
  return readGridPlot(chart) ?? readSingleAxisPlot(chart);
}

function readGridPlot(chart: EChartsType): TimePlot | null {
  const rect = readGridRect(chart);
  return (
    rect && {
      rect,
      timeToX: (time) => Number(chart.convertToPixel({ xAxisIndex: 0 }, time)),
      timeAt: (x, y) => timeAtPixel(chart, x, y),
    }
  );
}

function readSingleAxisPlot(chart: EChartsType): TimePlot | null {
  const rows = getSingleAxisRects(chart);
  const firstRow = rows.at(0);
  const lastRow = rows.at(-1);
  if (!firstRow || !lastRow) {
    return null;
  }

  const { x: left, width } = firstRow;
  const top = Math.min(firstRow.y, AXIS_PADDING);
  const spaceAboveFirstRow = firstRow.y - top;
  const lastAxisLine = lastRow.y + lastRow.height;
  const isInPlot = (x: number, y: number) =>
    x >= left && x <= left + width && y >= top && y <= lastAxisLine + spaceAboveFirstRow;

  return {
    rect: toWholePixels({ x: left, y: top, width, height: lastAxisLine - top }),
    timeToX: (time) => chart.convertToPixel('singleAxis', [time])[0],
    timeAt: (x, y) => (isInPlot(x, y) ? chart.convertFromPixel('singleAxis', [x, y])[0] : null),
  };
}
