/**
 * Asks for the chart's own menu when a trader right-clicks a chart (or presses
 * and holds it on touch), with the picture of the chart as it looked then.
 * `takePicture` gives the same picture to a control that opens without a menu.
 *
 * The browser's menu is replaced: it takes whatever image is under the pointer,
 * which on a chart is the crosshair's canvas alone, and a page cannot add an
 * entry of its own to it. The picture is composed by `lib/charts/chart-image`.
 *
 * Where the chart sits in a framed pane (`data-chart-pane`), the pane's blank
 * parts count as the chart too: a right-click anywhere inside the frame opens
 * the menu.
 *
 * @module components/charts/use-chart-snapshot
 */

import type { IChartApi } from 'lightweight-charts';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

import {
  composeChartImage,
  type ChartImageLabels,
} from '@/lib/charts/chart-image';

/** Elements inside the wrapper whose right-click is a right-click on the chart. */
const CHART_SURFACE = '[data-chart-surface]';

export interface ChartMenuRequest {
  /** Where the menu opens, in viewport pixels. */
  x: number;
  y: number;
  /** The whole chart as one picture. */
  image: HTMLCanvasElement;
}

export function useChartSnapshot(
  chart: IChartApi | null,
  surfaceRef: RefObject<HTMLElement | null>,
  getLabels: () => ChartImageLabels
): {
  request: ChartMenuRequest | null;
  close: () => void;
  takePicture: () => HTMLCanvasElement | null;
} {
  const [request, setRequest] = useState<ChartMenuRequest | null>(null);
  // read at the moment of the press, so the listener need not be re-attached
  const getLabelsRef = useRef(getLabels);
  getLabelsRef.current = getLabels;

  useEffect(() => {
    const wrapper = surfaceRef.current;
    if (!wrapper || !chart) return;
    const area = wrapper.closest<HTMLElement>('[data-chart-pane]') ?? wrapper;

    // the pane itself is the target only where nothing else lies: its blank part
    const onSurface = (target: EventTarget | null): boolean =>
      target === area ||
      (target instanceof Element && target.closest(CHART_SURFACE) !== null);

    const onContextMenu = (event: MouseEvent): void => {
      if (!onSurface(event.target)) return;
      // composed first: should it fail, the browser's own menu still opens
      const image = composeChartImage(chart, getLabelsRef.current());
      event.preventDefault();
      setRequest({ x: event.clientX, y: event.clientY, image });
    };

    area.addEventListener('contextmenu', onContextMenu);
    return (): void => {
      area.removeEventListener('contextmenu', onContextMenu);
      setRequest(null);
    };
  }, [chart, surfaceRef]);

  const close = useCallback(() => setRequest(null), []);
  const takePicture = useCallback(
    () => (chart ? composeChartImage(chart, getLabelsRef.current()) : null),
    [chart]
  );

  return { request, close, takePicture };
}
