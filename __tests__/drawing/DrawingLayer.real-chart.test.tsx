/**
 * Drawing with the mouse on a REAL lightweight-charts chart.
 *
 * The presses are sent where the browser sends them: to the chart's own
 * canvases, which the library stacks above everything else in the box
 * (z-index 1 and 2). A layer beside the chart never hears them.
 */

import React, { useEffect, useRef, useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from '@jest/globals';
import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';

import { DrawingLayer } from '@/components/charts/drawing/DrawingLayer';
import type {
  DrawingType,
  MarkSnapshot,
} from '@/components/charts/drawing/types';

import {
  loadRealLibrary,
  settle,
  type Library,
} from '../helpers/real-lightweight-charts';

// what the layer last handed to persistence: the marks on the chart
const mockSaved: MarkSnapshot[][] = [];

jest.mock('@/components/charts/drawing/persistence', () => {
  const memory = () => ({
    load: () => Promise.resolve([]),
    sync: (marks: MarkSnapshot[]) => {
      mockSaved.push(marks);
      return Promise.resolve();
    },
    resolveServerId: () => Promise.resolve(null),
  });
  return {
    createDrawingPersistence: memory,
    createInMemoryPersistence: memory,
  };
});
jest.mock('@/components/charts/drawing/AlertDialog', () => ({
  AlertDialog: () => null,
}));
jest.mock('@/components/charts/drawing/StyleEditor', () => ({
  StyleEditor: () => null,
}));

const MAGNET = 1;
const NORMAL = 0;
const START = Date.UTC(2026, 10, 25) / 1000;

let library: Library;
let chart: IChartApi;

/** The box as `TradingChart` builds it: the chart, and the layer beside it. */
function Harness({ tool }: { tool: DrawingType | null }) {
  const container = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<{
    chart: IChartApi;
    series: ISeriesApi<'Candlestick'>;
  } | null>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    chart = library.createChart(element, {
      width: 800,
      height: 400,
      crosshair: { mode: MAGNET },
    });
    const series = chart.addSeries(library.CandlestickSeries);
    series.setData(
      Array.from({ length: 100 }, (_, index) => ({
        time: (START + index * 900) as UTCTimestamp,
        open: 100,
        high: 110,
        low: 90,
        close: 100,
      }))
    );
    chart.timeScale().fitContent();
    setApi({ chart, series });
  }, []);

  return (
    <div>
      <div ref={container} />
      <input aria-label="chat" />
      {api && (
        <DrawingLayer
          chart={api.chart}
          series={api.series}
          symbol="XAUUSD"
          timeframe="M15"
          hideToolbar
          externalTool={tool}
        />
      )}
    </div>
  );
}

async function setup(tool: DrawingType | null) {
  const view = render(<Harness tool={tool} />);
  await act(() => settle(3));
  const canvas = chart.chartElement().querySelector('canvas');
  if (!canvas) throw new Error('the chart drew no canvas');
  return { ...view, canvas };
}

/** One press and release, with the mouse events the library itself listens to. */
async function click(target: Element, x: number, y: number): Promise<void> {
  const at = { bubbles: true, button: 0, clientX: x, clientY: y };
  await act(async () => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      target.dispatchEvent(new MouseEvent(type, at));
    }
    await settle(2);
  });
}

const press = (target: Window | Element, key: string): void => {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
};

const marks = (): MarkSnapshot[] => mockSaved.at(-1) ?? [];

beforeAll(() => {
  library = loadRealLibrary();
});

afterEach(async () => {
  // the layer first: it takes its marks off a chart that still exists
  cleanup();
  await settle(2);
  chart.remove();
  mockSaved.length = 0;
});

describe('drawing on the chart with the mouse', () => {
  it('draws a horizontal line with one click', async () => {
    const { canvas } = await setup('HLINE');

    await click(canvas, 300, 150);

    expect(marks().map((mark) => mark.type)).toEqual(['HLINE']);
  });

  it('draws a trendline with two clicks', async () => {
    const { canvas } = await setup('TRENDLINE');

    await click(canvas, 200, 250);
    await click(canvas, 500, 100);

    expect(marks().map((mark) => mark.type)).toEqual(['TRENDLINE']);
    const [from, to] = marks()[0]?.anchors ?? [];
    expect(to?.time).toBeGreaterThan(from?.time ?? Infinity);
    expect(to?.price).toBeGreaterThan(from?.price ?? Infinity);
  });

  it('leaves the chart alone while no tool is picked', async () => {
    const { canvas } = await setup(null);

    await click(canvas, 300, 150);

    expect(mockSaved).toHaveLength(0);
  });

  it('does not place a point on the price scale or the time scale', async () => {
    const { canvas } = await setup('HLINE');

    await click(canvas, 799, 150);
    await click(canvas, 300, 399);

    expect(mockSaved).toHaveLength(0);
  });

  it('keeps the new line selected, so Delete removes it', async () => {
    const { canvas } = await setup('HLINE');
    await click(canvas, 300, 150);

    press(window, 'Delete');

    expect(marks()).toEqual([]);
  });

  it('keeps the drawing when the trader erases text in a field', async () => {
    const { canvas, getByLabelText } = await setup('HLINE');
    await click(canvas, 300, 150);

    press(getByLabelText('chat'), 'Backspace');
    press(getByLabelText('chat'), 'Delete');

    expect(marks()).toHaveLength(1);
  });

  it('frees the crosshair while drawing, then gives the magnet back', async () => {
    const { canvas, rerender } = await setup('HLINE');
    // the price under the pointer is the price of the point to be placed
    expect(chart.options().crosshair.mode).toBe(NORMAL);

    await click(canvas, 300, 150);
    press(window, 'Escape');
    rerender(<Harness tool={null} />);

    expect(chart.options().crosshair.mode).toBe(MAGNET);
  });

  it('places points in the empty area right of the last bar', async () => {
    const { canvas } = await setup('TRENDLINE');
    await act(async () => {
      chart.timeScale().setVisibleLogicalRange({ from: 40, to: 139 });
      await settle(3);
    });
    const newest = START + 99 * 900;

    await click(canvas, 100, 250);
    await click(canvas, 650, 100);

    expect(marks().map((mark) => mark.type)).toEqual(['TRENDLINE']);
    expect(marks()[0]?.anchors[1]?.time).toBeGreaterThan(newest);
  });
});
