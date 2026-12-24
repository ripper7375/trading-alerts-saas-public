/**
 * The drawings stay on the chart while the page around it re-renders.
 *
 * Every press on a stacked pane re-renders `MtfStackedCharts`, which hands the
 * layer a new callback. Rebuilding the engine for that took every mark off the
 * chart until it was read from the server again, so the picture taken on a
 * right-click had no drawings in it.
 */

import React from 'react';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from '@jest/globals';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';

import { DrawingLayer } from '@/components/charts/drawing/DrawingLayer';

type Callbacks = { onActiveToolChange?: (tool: string | null) => void };

const mockBuilt: Callbacks[] = [];
const mockDestroy = jest.fn();

jest.mock('@/components/charts/drawing/engine/DrawingEngine', () => ({
  DrawingEngine: jest
    .fn()
    .mockImplementation((_chart: unknown, _series: unknown, callbacks) => {
      mockBuilt.push(callbacks as Callbacks);
      return {
        destroy: () => mockDestroy(),
        loadMarks: jest.fn(),
        setActiveTool: jest.fn(),
      };
    }),
}));
jest.mock('@/components/charts/drawing/engine/PointerController', () => ({
  PointerController: jest.fn().mockImplementation(() => ({
    destroy: jest.fn(),
  })),
}));
jest.mock('@/components/charts/drawing/persistence', () => {
  const nothing = () => ({
    load: () => Promise.resolve([]),
    sync: () => Promise.resolve(),
    resolveServerId: () => Promise.resolve(null),
  });
  return {
    createDrawingPersistence: nothing,
    createInMemoryPersistence: nothing,
  };
});
jest.mock('@/components/charts/drawing/AlertDialog', () => ({
  AlertDialog: () => null,
}));
jest.mock('@/components/charts/drawing/StyleEditor', () => ({
  StyleEditor: () => null,
}));

const chart = {
  chartElement: () => document.createElement('div'),
  subscribeClick: jest.fn(),
  unsubscribeClick: jest.fn(),
} as unknown as IChartApi;
const series = {} as ISeriesApi<'Candlestick'>;

const layer = (
  onActiveToolChange: (tool: string | null) => void,
  timeframe = 'M15'
) => (
  <DrawingLayer
    chart={chart}
    series={series}
    symbol="XAUUSD"
    timeframe={timeframe}
    hideToolbar
    onActiveToolChange={onActiveToolChange}
  />
);

beforeEach(() => {
  mockBuilt.length = 0;
  mockDestroy.mockClear();
});

describe('DrawingLayer', () => {
  it('keeps the same engine, and so its marks, across a re-render', () => {
    const view = render(layer(() => {}));

    view.rerender(layer(() => {}));

    expect(mockBuilt).toHaveLength(1);
    expect(mockDestroy).not.toHaveBeenCalled();
  });

  it('reports to the callback of the latest render', () => {
    const first = jest.fn();
    const latest = jest.fn();
    const view = render(layer(first));
    view.rerender(layer(latest));

    mockBuilt.at(-1)?.onActiveToolChange?.('HLINE');

    expect(latest).toHaveBeenCalledWith('HLINE');
    expect(first).not.toHaveBeenCalled();
  });

  it('starts again for another timeframe', () => {
    const view = render(layer(() => {}));

    view.rerender(layer(() => {}, 'M5'));

    expect(mockBuilt).toHaveLength(2);
    expect(mockDestroy).toHaveBeenCalledTimes(1);
  });
});
