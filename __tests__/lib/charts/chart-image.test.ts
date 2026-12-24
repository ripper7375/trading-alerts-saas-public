/**
 * The picture "Save image as" gets: the chart's own screenshot (candles, the
 * drawings, the M5 overlay, news lines, alert markers) plus the text the page
 * lays over the canvases, which the library's screenshot knows nothing about.
 */

import { describe, expect, it, jest } from '@jest/globals';
import type { IChartApi } from 'lightweight-charts';

import { composeChartImage } from '@/lib/charts/chart-image';

interface Drawn {
  text: string;
  x: number;
  y: number;
  font: string;
  color: string;
  align: string;
}

const box = (
  left: number,
  top: number,
  width: number,
  height: number
): DOMRect => ({ left, top, width, height }) as DOMRect;

/** A screenshot canvas at twice the CSS size, recording what is written on it. */
function fakeChart(): {
  chart: IChartApi;
  image: HTMLCanvasElement;
  drawn: Drawn[];
  scale: jest.Mock;
  takeScreenshot: jest.Mock;
} {
  const drawn: Drawn[] = [];
  const scale = jest.fn();
  const context = {
    font: '',
    fillStyle: '',
    textAlign: '',
    textBaseline: '',
    letterSpacing: '0px',
    save: jest.fn(),
    restore: jest.fn(),
    scale,
    fillRect: jest.fn(),
    measureText: jest.fn(() => ({ width: 80 })),
    fillText(text: string, x: number, y: number) {
      drawn.push({
        text,
        x,
        y,
        font: this.font,
        color: this.fillStyle,
        align: this.textAlign,
      });
    },
  };
  const image = document.createElement('canvas');
  image.width = 800;
  image.height = 400;
  image.getContext = (() => context) as unknown as typeof image.getContext;

  const element = document.createElement('div');
  element.getBoundingClientRect = () => box(100, 50, 400, 200);

  const takeScreenshot = jest.fn(() => image);
  const chart = {
    takeScreenshot,
    chartElement: () => element,
    options: () => ({
      layout: {
        background: { type: 'solid', color: '#0a0e17' },
        textColor: '#94a3b8',
      },
    }),
  } as unknown as IChartApi;

  return { chart, image, drawn, scale, takeScreenshot };
}

function watermark(): HTMLElement {
  const holder = document.createElement('div');
  const lines: [string, DOMRect, string][] = [
    ['DavinTrade', box(160, 100, 280, 60), '72px'],
    ['XAUUSD M15', box(180, 170, 240, 40), '48px'],
  ];
  for (const [text, rect, size] of lines) {
    const line = document.createElement('span');
    line.textContent = text;
    line.style.fontFamily = 'Inter';
    line.style.fontSize = size;
    line.style.fontWeight = '700';
    line.style.color = 'rgba(100, 116, 139, 0.35)';
    line.getBoundingClientRect = () => rect;
    holder.appendChild(line);
  }
  document.body.appendChild(holder);
  return holder;
}

describe('composeChartImage', () => {
  it('takes the top layer (the selected drawing) and leaves the crosshair out', () => {
    const { chart, image, takeScreenshot } = fakeChart();

    const result = composeChartImage(chart, {
      watermark: null,
      caption: 'XAUUSD · M15',
    });

    expect(result).toBe(image);
    expect(takeScreenshot).toHaveBeenCalledWith(true, false);
  });

  it('writes the watermark where the page shows it, in its own font and colour', () => {
    const { chart, drawn, scale } = fakeChart();

    composeChartImage(chart, {
      watermark: watermark(),
      caption: 'XAUUSD · M15',
    });

    expect(scale).toHaveBeenCalledWith(2, 2);
    expect(drawn).toEqual([
      expect.objectContaining({
        text: 'DavinTrade',
        x: 200,
        y: 80,
        align: 'center',
        color: 'rgba(100, 116, 139, 0.35)',
      }),
      expect.objectContaining({ text: 'XAUUSD M15', x: 200, y: 140 }),
    ]);
    expect(drawn[0]?.font).toContain('700 72px');
    expect(drawn[0]?.font).toContain('Inter');
  });

  it('names the chart in the corner when the page has no watermark', () => {
    const { chart, drawn } = fakeChart();

    composeChartImage(chart, { watermark: null, caption: 'XAUUSD · M15' });

    expect(drawn).toEqual([
      expect.objectContaining({ text: 'XAUUSD · M15', color: '#94a3b8' }),
    ]);
    expect(drawn[0]?.x).toBeLessThan(40);
    expect(drawn[0]?.y).toBeLessThan(40);
  });

  it('still hands back the screenshot when the canvas has no 2D context', () => {
    const { chart, image } = fakeChart();
    image.getContext = (() => null) as typeof image.getContext;

    expect(composeChartImage(chart, { watermark: null, caption: 'x' })).toBe(
      image
    );
  });
});
