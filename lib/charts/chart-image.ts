/**
 * The picture of a chart as the page shows it.
 *
 * lightweight-charts stacks several canvases, the crosshair's on top, so what
 * the browser saves from a right-click is that one transparent layer. The
 * library's `takeScreenshot()` puts the layers back together: candles, the
 * drawings, the M5 overlay, news lines, alert markers, both scales. It knows
 * nothing of the HTML the page lays over the canvases, so that is written on
 * here.
 *
 * @module lib/charts/chart-image
 */

import type { IChartApi } from 'lightweight-charts';

export interface ChartImageLabels {
  /** The page's watermark over the chart: each child element is one line. */
  watermark: Element | null;
  /** Names the chart in its top left corner when there is no watermark. */
  caption: string;
}

/** Space between the caption and the chart's edges, and inside its backing. */
const CAPTION_MARGIN = 8;
const CAPTION_PADDING = 6;
const CAPTION_HEIGHT = 22;

/** Writes each line of the watermark where, and how, the page draws it. */
function drawWatermark(
  context: CanvasRenderingContext2D,
  watermark: Element,
  area: DOMRect
): void {
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  for (const line of Array.from(watermark.children)) {
    const box = line.getBoundingClientRect();
    const style = window.getComputedStyle(line);
    context.font = `${style.fontStyle || 'normal'} ${style.fontWeight || 'normal'} ${style.fontSize} ${style.fontFamily}`;
    context.fillStyle = style.color;
    // not in every browser's canvas; without it the letters sit closer
    if ('letterSpacing' in context) {
      context.letterSpacing =
        style.letterSpacing && style.letterSpacing !== 'normal'
          ? style.letterSpacing
          : '0px';
    }
    context.fillText(
      line.textContent ?? '',
      box.left - area.left + box.width / 2,
      box.top - area.top + box.height / 2,
      area.width
    );
  }
}

/** Writes the chart's name in the top left corner, in the chart's colours. */
function drawCaption(
  context: CanvasRenderingContext2D,
  chart: IChartApi,
  caption: string
): void {
  const layout = chart.options().layout;
  const background = layout?.background;
  context.font = `600 12px ${window.getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';

  if (background && 'color' in background) {
    context.fillStyle = background.color;
    context.fillRect(
      CAPTION_MARGIN,
      CAPTION_MARGIN,
      context.measureText(caption).width + CAPTION_PADDING * 2,
      CAPTION_HEIGHT
    );
  }
  context.fillStyle = layout?.textColor ?? '#94a3b8';
  context.fillText(
    caption,
    CAPTION_MARGIN + CAPTION_PADDING,
    CAPTION_MARGIN + CAPTION_HEIGHT / 2
  );
}

/**
 * The chart as one canvas, at the screen's pixel density. The crosshair, which
 * follows the pointer that asked for the picture, is left out.
 */
export function composeChartImage(
  chart: IChartApi,
  labels: ChartImageLabels
): HTMLCanvasElement {
  // the top layer too: the selected drawing is painted there
  const image = chart.takeScreenshot(true, false);
  const context = image.getContext('2d');
  if (!context) return image;

  const area = chart.chartElement().getBoundingClientRect();
  const scale = area.width > 0 ? image.width / area.width : 1;

  context.save();
  context.scale(scale, scale);
  if (labels.watermark) drawWatermark(context, labels.watermark, area);
  else drawCaption(context, chart, labels.caption);
  context.restore();

  return image;
}
