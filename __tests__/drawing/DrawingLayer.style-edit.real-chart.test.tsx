/**
 * Editing the selected drawing from the toolbar above the two charts.
 *
 * That toolbar belongs to neither chart, so it asks for the editor and the
 * layer that holds the selection answers. The chart, the engine and the style
 * editor here are the real ones.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals';
import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';

import { DrawingLayer } from '@/components/charts/drawing/DrawingLayer';
import { requestStyleEdit } from '@/components/charts/drawing/styleEditRequest';
import type {
  DrawingType,
  MarkSnapshot,
} from '@/components/charts/drawing/types';
import { getCountryByCode } from '@/lib/country-config';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  preferencesFromCountry,
} from '@/lib/i18n/locale-resolver';

import {
  loadRealLibrary,
  settle,
  type Library,
} from '../helpers/real-lightweight-charts';

// what each chart's layer last handed to persistence
const mockSaved: Record<string, MarkSnapshot[]> = {};

jest.mock('@/components/charts/drawing/persistence', () => {
  const memory = (_symbol?: string, timeframe = '') => ({
    load: () => Promise.resolve([]),
    sync: (marks: MarkSnapshot[]) => {
      mockSaved[timeframe] = marks;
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

const START = Date.UTC(2026, 10, 25) / 1000;

let library: Library;
const charts = new Map<string, IChartApi>();

/** The box as `TradingChart` builds it: the chart, and the layer beside it. */
function Harness({
  timeframe,
  tool,
  onSelectionChange,
}: {
  timeframe: string;
  tool: DrawingType | null;
  onSelectionChange?: (hasSelection: boolean) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<{
    chart: IChartApi;
    series: ISeriesApi<'Candlestick'>;
  } | null>(null);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const chart = library.createChart(element, { width: 800, height: 400 });
    charts.set(timeframe, chart);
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
  }, [timeframe]);

  return (
    <div>
      <div ref={container} />
      {api && (
        <DrawingLayer
          chart={api.chart}
          series={api.series}
          symbol="XAUUSD"
          timeframe={timeframe}
          hideToolbar
          externalTool={tool}
          {...(onSelectionChange === undefined ? {} : { onSelectionChange })}
        />
      )}
    </div>
  );
}

const show = async (ui: React.ReactElement) => {
  const view = render(ui, { wrapper: LocaleProvider });
  await act(() => settle(3));
  return view;
};

const canvasOf = (timeframe: string): HTMLCanvasElement => {
  const canvas = charts.get(timeframe)?.chartElement().querySelector('canvas');
  if (!canvas) throw new Error(`the ${timeframe} chart drew no canvas`);
  return canvas;
};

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

const askToEdit = (): void => {
  act(() => requestStyleEdit());
};

const styleOf = (timeframe: string) => mockSaved[timeframe]?.[0]?.style;

beforeAll(() => {
  library = loadRealLibrary();
  // what Radix Select asks of an element, and jsdom does not implement
  Element.prototype.scrollIntoView = () => undefined;
});

beforeEach(() => {
  localStorage.setItem(
    LOCALE_STORAGE_KEY,
    JSON.stringify(preferencesFromCountry(getCountryByCode('gb')))
  );
});

afterEach(async () => {
  // the layers first: they take their marks off charts that still exist
  cleanup();
  await settle(2);
  charts.forEach((chart) => chart.remove());
  charts.clear();
  for (const key of Object.keys(mockSaved)) delete mockSaved[key];
});

describe('editing the selected drawing from outside the chart', () => {
  it('changes the colour of the selected line', async () => {
    await show(<Harness timeframe="M15" tool="HLINE" />);
    await click(canvasOf('M15'), 300, 150);

    askToEdit();
    fireEvent.change(screen.getByLabelText('Color'), {
      target: { value: '#ff0000' },
    });

    expect(styleOf('M15')?.color).toBe('#ff0000');
  });

  it('changes the width of the selected line', async () => {
    await show(<Harness timeframe="M15" tool="HLINE" />);
    await click(canvasOf('M15'), 300, 150);

    askToEdit();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Line width' }), {
      key: 'ArrowDown',
    });
    fireEvent.keyDown(screen.getByRole('option', { name: '4px' }), {
      key: 'Enter',
    });

    expect(styleOf('M15')?.lineWidth).toBe(4);
  });

  it('writes the label of a text mark', async () => {
    await show(<Harness timeframe="M15" tool="TEXT" />);
    await click(canvasOf('M15'), 300, 150);

    askToEdit();
    fireEvent.change(screen.getByLabelText('Text'), {
      target: { value: 'Resistance' },
    });

    expect(styleOf('M15')?.['text']).toBe('Resistance');
  });

  it('opens nothing while no drawing is selected', async () => {
    await show(<Harness timeframe="M15" tool={null} />);

    askToEdit();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is answered only by the chart that has the selection', async () => {
    await show(
      <>
        <Harness timeframe="M15" tool="HLINE" />
        <Harness timeframe="M5" tool="HLINE" />
      </>
    );
    await click(canvasOf('M15'), 300, 150);
    await click(canvasOf('M5'), 300, 250);

    askToEdit();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Color'), {
      target: { value: '#ff0000' },
    });

    // the press on the lower chart took the selection from the upper one
    expect(styleOf('M5')?.color).toBe('#ff0000');
    expect(styleOf('M15')?.color).toBe('#2962FF');
  });

  it('keeps the drawing when a key is pressed on a button of the editor', async () => {
    await show(<Harness timeframe="M15" tool="HLINE" />);
    await click(canvasOf('M15'), 300, 150);
    askToEdit();

    const done = screen.getByRole('button', { name: 'Done' });
    fireEvent.keyDown(done, { key: 'Delete' });
    fireEvent.keyDown(done, { key: 'Backspace' });

    expect(mockSaved['M15']).toHaveLength(1);
  });

  it('tells the page whether a drawing of this chart is selected', async () => {
    const onSelectionChange = jest.fn();
    const view = await show(
      <Harness
        timeframe="M15"
        tool="HLINE"
        onSelectionChange={onSelectionChange}
      />
    );

    await click(canvasOf('M15'), 300, 150);
    expect(onSelectionChange).toHaveBeenLastCalledWith(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith(false);

    onSelectionChange.mockClear();
    view.unmount();
    // a chart that goes away takes its selection with it
    expect(onSelectionChange).toHaveBeenLastCalledWith(false);
  });
});
