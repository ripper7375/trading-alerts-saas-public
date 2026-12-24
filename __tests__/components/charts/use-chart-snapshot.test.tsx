/**
 * Right-clicking a chart puts the whole picture under the pointer, so the
 * browser's own "Save image as" and "Copy image" get it instead of the one
 * canvas that happens to be on top (the crosshair's).
 */

import React, { useRef } from 'react';
import { render } from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { IChartApi } from 'lightweight-charts';

import { useChartSnapshot } from '@/components/charts/use-chart-snapshot';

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

function Harness({ api = chart }: { api?: IChartApi | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useChartSnapshot(api, ref, () => ({ watermark: null, caption: 'XAUUSD' }));
  return (
    <div ref={ref} data-testid="wrapper">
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
  useChartSnapshot(chart, ref, () => ({ watermark: null, caption: 'XAUUSD' }));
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

const fire = (
  target: Element | Document,
  type: string,
  init: MouseEventInit = {}
): void => {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, ...init }));
};

function setup() {
  const view = render(<Harness />);
  const wrapper = view.getByTestId('wrapper');
  wrapper.getBoundingClientRect = () =>
    ({ left: 16, top: 16, width: 400, height: 200 }) as DOMRect;
  return {
    ...view,
    wrapper,
    surface: view.getByTestId('top-canvas'),
    button: view.getByTestId('toolbar-button'),
    snapshot: () =>
      wrapper.querySelector<HTMLCanvasElement>('canvas[data-chart-snapshot]'),
  };
}

const rightPress = (target: Element): void =>
  fire(target, 'pointerdown', { button: 2, buttons: 2 });

beforeEach(() => {
  jest.useFakeTimers();
  takeScreenshot.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useChartSnapshot', () => {
  it('covers the chart with a see-through picture on a right press', () => {
    const { surface, snapshot } = setup();

    rightPress(surface);

    const image = snapshot();
    expect(image).not.toBeNull();
    expect(image?.style.position).toBe('absolute');
    expect(image?.style.opacity).toBe('0');
    // the whole box: how big it looks does not change what gets saved
    expect(image?.style.width).toBe('100%');
    expect(image?.style.height).toBe('100%');
    // above the watermark (10), the loading layer (15) and the badge (20)
    expect(Number(image?.style.zIndex)).toBeGreaterThan(20);
  });

  it('does nothing for an ordinary press', () => {
    const { surface, snapshot } = setup();

    fire(surface, 'pointerdown', { button: 0, buttons: 1 });

    expect(snapshot()).toBeNull();
    expect(takeScreenshot).not.toHaveBeenCalled();
  });

  it('leaves a right press on the chart controls alone', () => {
    const { button, snapshot } = setup();

    rightPress(button);

    expect(snapshot()).toBeNull();
  });

  it('serves a right press on the blank part of the chart pane', () => {
    const view = render(<PaneHarness />);
    const pane = view.getByTestId('pane');

    rightPress(pane);

    expect(pane.querySelector('canvas[data-chart-snapshot]')).not.toBeNull();
  });

  it('leaves alone a control that sits in the pane beside the chart', () => {
    const view = render(<PaneHarness />);

    rightPress(view.getByTestId('banner-button'));

    expect(
      view.getByTestId('pane').querySelector('canvas[data-chart-snapshot]')
    ).toBeNull();
  });

  it('serves a long press on touch, which opens the menu without a right press', () => {
    const { surface, snapshot } = setup();

    fire(surface, 'contextmenu', { button: 0 });

    expect(snapshot()).not.toBeNull();
  });

  it('keeps one picture from the press through to the menu', () => {
    const { surface, snapshot } = setup();

    rightPress(surface);
    const first = snapshot();
    fire(first as Element, 'contextmenu', { button: 2 });

    expect(snapshot()).toBe(first);
    expect(takeScreenshot).toHaveBeenCalledTimes(1);
  });

  it('keeps the picture while the right button is still held', () => {
    const { surface, snapshot } = setup();

    rightPress(surface);
    fire(document, 'pointermove', { buttons: 2 });
    jest.advanceTimersByTime(1000);

    expect(snapshot()).not.toBeNull();
  });

  it('takes the picture away shortly after the pointer moves freely again', () => {
    const { surface, snapshot } = setup();

    rightPress(surface);
    fire(document, 'pointermove', { buttons: 0 });
    // not at once: "Save image as" reads the picture just after the menu closes
    expect(snapshot()).not.toBeNull();
    jest.advanceTimersByTime(1000);

    expect(snapshot()).toBeNull();
  });

  it.each(['pointerdown', 'keydown', 'wheel'])(
    'takes the picture away at once on the next %s',
    (type) => {
      const { surface, snapshot } = setup();

      rightPress(surface);
      fire(document.body, type, { button: 0 });

      expect(snapshot()).toBeNull();
    }
  );

  it('takes a fresh picture on every right press', () => {
    const { surface, wrapper, snapshot } = setup();

    rightPress(surface);
    const first = snapshot();
    rightPress(first as Element);

    expect(takeScreenshot).toHaveBeenCalledTimes(2);
    expect(snapshot()).not.toBe(first);
    expect(
      wrapper.querySelectorAll('canvas[data-chart-snapshot]')
    ).toHaveLength(1);
  });

  it('removes the picture and its listeners with the chart', () => {
    const { surface, wrapper, snapshot, unmount } = setup();
    rightPress(surface);

    unmount();

    expect(wrapper.querySelector('canvas[data-chart-snapshot]')).toBeNull();
    rightPress(surface);
    expect(snapshot()).toBeNull();
  });

  it('waits for the chart to exist', () => {
    const view = render(<Harness api={null} />);

    rightPress(view.getByTestId('top-canvas'));

    expect(
      view.getByTestId('wrapper').querySelector('canvas[data-chart-snapshot]')
    ).toBeNull();
  });
});
