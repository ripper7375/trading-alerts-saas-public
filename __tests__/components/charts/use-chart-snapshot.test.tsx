/**
 * Right-clicking a chart asks for the chart's own menu, with the whole chart as
 * one picture, in place of the browser's menu (which would save only the one
 * canvas that happens to be on top: the crosshair's).
 */

import React, { useRef } from 'react';
import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { IChartApi } from 'lightweight-charts';

import {
  useChartSnapshot,
  type ChartMenuRequest,
} from '@/components/charts/use-chart-snapshot';

// jsdom has no 2D canvas: what is written on the picture has its own suite
// (__tests__/lib/charts/chart-image.test.ts)
const takeScreenshot = jest.fn(() => {
  const canvas = document.createElement('canvas');
  canvas.getContext = (() => null) as typeof canvas.getContext;
  return canvas;
});
const chartElement = document.createElement('div');
chartElement.getBoundingClientRect = () =>
  ({ left: 16, top: 16, width: 400, height: 200 }) as DOMRect;
const chart = {
  takeScreenshot,
  chartElement: () => chartElement,
  options: () => ({ layout: {} }),
} as unknown as IChartApi;

let latest: ChartMenuRequest | null = null;
let closeMenu: () => void = () => {};

function useProbe(
  api: IChartApi | null,
  ref: React.RefObject<HTMLDivElement | null>
): void {
  const { request, close } = useChartSnapshot(api, ref, () => ({
    watermark: null,
    caption: 'XAUUSD',
  }));
  latest = request;
  closeMenu = close;
}

function Harness({ api = chart }: { api?: IChartApi | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useProbe(api, ref);
  return (
    <div ref={ref}>
      <div data-chart-surface="">
        <canvas data-testid="top-canvas" />
      </div>
      <button data-testid="toolbar-button">tool</button>
    </div>
  );
}

/** A chart inside its pane, which has room below it and a notice of its own. */
function PaneHarness() {
  const ref = useRef<HTMLDivElement>(null);
  useProbe(chart, ref);
  return (
    <div data-chart-pane="" data-testid="pane">
      <div ref={ref}>
        <div data-chart-surface="">
          <canvas />
        </div>
      </div>
      <div>
        <button data-testid="banner-button">upgrade</button>
      </div>
    </div>
  );
}

/** Right-clicks `target`; true when the browser's own menu was kept off. */
const rightClick = (target: Element): boolean => {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    button: 2,
    clientX: 120,
    clientY: 80,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event.defaultPrevented;
};

beforeEach(() => {
  takeScreenshot.mockClear();
  latest = null;
});

describe('useChartSnapshot', () => {
  it('asks for the menu where the pointer is, with the whole chart', () => {
    const view = render(<Harness />);

    const prevented = rightClick(view.getByTestId('top-canvas'));

    expect(prevented).toBe(true);
    expect(latest).toMatchObject({ x: 120, y: 80 });
    expect(latest?.image).toBeInstanceOf(HTMLCanvasElement);
    // without the crosshair of the pointer that asked
    expect(takeScreenshot).toHaveBeenCalledWith(true, false);
  });

  it('leaves the browser menu to the chart controls', () => {
    const view = render(<Harness />);

    const prevented = rightClick(view.getByTestId('toolbar-button'));

    expect(prevented).toBe(false);
    expect(latest).toBeNull();
  });

  it('does nothing for an ordinary press', () => {
    const view = render(<Harness />);

    act(() => {
      view
        .getByTestId('top-canvas')
        .dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });

    expect(latest).toBeNull();
    expect(takeScreenshot).not.toHaveBeenCalled();
  });

  it('serves a right-click on the blank part of the chart pane', () => {
    const view = render(<PaneHarness />);

    rightClick(view.getByTestId('pane'));

    expect(latest).not.toBeNull();
  });

  it('leaves alone a control that sits in the pane beside the chart', () => {
    const view = render(<PaneHarness />);

    rightClick(view.getByTestId('banner-button'));

    expect(latest).toBeNull();
  });

  it('forgets the request when the menu closes', () => {
    const view = render(<Harness />);
    rightClick(view.getByTestId('top-canvas'));

    act(() => closeMenu());

    expect(latest).toBeNull();
  });

  it('stops listening when the chart is gone', () => {
    const view = render(<Harness />);
    const surface = view.getByTestId('top-canvas');

    view.unmount();

    expect(rightClick(surface)).toBe(false);
    expect(takeScreenshot).not.toHaveBeenCalled();
  });

  it('waits for the chart to exist', () => {
    const view = render(<Harness api={null} />);

    const prevented = rightClick(view.getByTestId('top-canvas'));

    expect(prevented).toBe(false);
    expect(latest).toBeNull();
  });
});
