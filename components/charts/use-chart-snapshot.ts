/**
 * Makes the browser's own right-click menu ("Save image as", "Copy image") act
 * on the whole chart.
 *
 * The menu takes whatever image is under the pointer, and on a chart that is
 * the crosshair's canvas alone. So the right press that opens the menu first
 * lays the composed picture (`lib/charts/chart-image`) over the chart, fully
 * see-through: nothing changes on screen, and the menu reads that picture. It
 * goes away once the trader is back at the page.
 *
 * Where the chart sits in a framed pane (`data-chart-pane`), the pane's blank
 * parts count as the chart too: a right-click anywhere inside the frame saves
 * it.
 *
 * @module components/charts/use-chart-snapshot
 */

import type { IChartApi } from 'lightweight-charts';
import { useEffect, useRef, type RefObject } from 'react';

import {
  composeChartImage,
  type ChartImageLabels,
} from '@/lib/charts/chart-image';

/** Elements inside the wrapper whose right-click is a right-click on the chart. */
const CHART_SURFACE = '[data-chart-surface], canvas[data-chart-snapshot]';

/**
 * How long the picture outlives the first free movement of the pointer. The
 * browser reads it just after the menu closes, so it must not go at once.
 */
const REMOVE_DELAY_MS = 300;

/** Above the watermark, the loading layer and the corner badge of a chart. */
const SNAPSHOT_Z_INDEX = '30';

export function useChartSnapshot(
  chart: IChartApi | null,
  surfaceRef: RefObject<HTMLElement | null>,
  getLabels: () => ChartImageLabels
): void {
  // read at the moment of the press, so the listeners need not be re-attached
  const getLabelsRef = useRef(getLabels);
  getLabelsRef.current = getLabels;

  useEffect(() => {
    const wrapper = surfaceRef.current;
    if (!wrapper || !chart) return;
    const area = wrapper.closest<HTMLElement>('[data-chart-pane]') ?? wrapper;

    let snapshot: HTMLCanvasElement | null = null;
    let removal: number | null = null;

    const remove = (): void => {
      if (removal !== null) window.clearTimeout(removal);
      removal = null;
      snapshot?.remove();
      snapshot = null;
      document.removeEventListener('pointermove', onMove, true);
      document.removeEventListener('pointerdown', remove, true);
      document.removeEventListener('keydown', remove, true);
      document.removeEventListener('wheel', remove, true);
      window.removeEventListener('resize', remove);
    };

    function onMove(event: PointerEvent): void {
      // a held button means the menu has not opened yet
      if (event.buttons !== 0 || removal !== null) return;
      removal = window.setTimeout(remove, REMOVE_DELAY_MS);
    }

    // the pane itself is the target only where nothing else lies: its blank part
    const onSurface = (target: EventTarget | null): boolean =>
      target === area ||
      (target instanceof Element && target.closest(CHART_SURFACE) !== null);

    const show = (): void => {
      remove();
      if (!chart) return;
      const image = composeChartImage(chart, getLabelsRef.current());
      image.setAttribute('data-chart-snapshot', '');
      image.setAttribute('aria-hidden', 'true');
      // stretched over the whole box: the menu saves the canvas's own pixels,
      // so how big it is laid out does not change the picture
      Object.assign(image.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        width: '100%',
        height: '100%',
        zIndex: SNAPSHOT_Z_INDEX,
        opacity: '0',
      });
      area.appendChild(image);
      snapshot = image;
      document.addEventListener('pointermove', onMove, true);
      document.addEventListener('pointerdown', remove, true);
      document.addEventListener('keydown', remove, true);
      document.addEventListener('wheel', remove, true);
      window.addEventListener('resize', remove);
    };

    const onPointerDown = (event: PointerEvent): void => {
      // on a Mac, Control with the primary button opens the menu too
      const opensMenu =
        event.button === 2 ||
        (event.button === 0 &&
          event.ctrlKey &&
          navigator.userAgent.includes('Mac'));
      if (opensMenu && onSurface(event.target)) show();
    };

    // a long press on touch opens the menu without a right press
    const onContextMenu = (event: MouseEvent): void => {
      if (snapshot === null && onSurface(event.target)) show();
    };

    area.addEventListener('pointerdown', onPointerDown, true);
    area.addEventListener('contextmenu', onContextMenu, true);
    return (): void => {
      area.removeEventListener('pointerdown', onPointerDown, true);
      area.removeEventListener('contextmenu', onContextMenu, true);
      remove();
    };
  }, [chart, surfaceRef]);
}
