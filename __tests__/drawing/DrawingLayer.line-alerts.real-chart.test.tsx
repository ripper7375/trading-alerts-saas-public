/**
 * Line alerts from the two-chart view: add one to the selected drawing, see it
 * listed, remove it; and "Extend to the right" for a trendline.
 *
 * The chart, the engine, the dialogs, the alerts list and the persistence here
 * are the real ones. `fetch` is stood in by a small copy of the drawings and
 * line-alerts routes.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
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

import { requestAddAlert } from '@/components/charts/drawing/alertRequest';
import { DrawingLayer } from '@/components/charts/drawing/DrawingLayer';
import { levelsForMark } from '@/components/charts/drawing/geometry';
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

const mockUseSession = jest.fn();
jest.mock('next-auth/react', () => ({
  useSession: () => mockUseSession(),
}));

// the list takes `fetch` when its module loads, before a test has stood it in
jest.mock('@/components/charts/drawing/alertsApi', () => {
  const actual = jest.requireActual<
    typeof import('@/components/charts/drawing/alertsApi')
  >('@/components/charts/drawing/alertsApi');
  return {
    createAlertsApi: () =>
      actual.createAlertsApi((input, init) => global.fetch(input, init)),
  };
});

const FLAG = 'NEXT_PUBLIC_LINE_ALERTS_ENABLED';
const flagBefore = process.env[FLAG];

const START = Date.UTC(2026, 10, 25) / 1000;

interface SavedDrawing {
  id: string;
  type: MarkSnapshot['type'];
  anchors: MarkSnapshot['anchors'];
  style: MarkSnapshot['style'];
}

interface SavedAlert {
  id: string;
  drawingId: string;
  targetLevel: string;
  direction: string;
  name: string | null;
}

/** The server, as far as the layer talks to it. */
let drawings: SavedDrawing[] = [];
let alerts: SavedAlert[] = [];
let posted: Record<string, unknown>[] = [];
let nextId = 0;

const reply = (status: number, body: unknown) =>
  Promise.resolve({
    ok: status < 400,
    status,
    json: () => Promise.resolve(body),
  });

const listed = (alert: SavedAlert) => ({
  id: alert.id,
  targetLevel: alert.targetLevel,
  direction: alert.direction,
  tolerance: 0,
  cooldownSec: 60,
  oneShot: false,
  alert: {
    id: `alert_of_${alert.id}`,
    name: alert.name,
    isActive: true,
    lastTriggered: null,
    triggerCount: 0,
  },
  drawing: {
    type: drawings.find((d) => d.id === alert.drawingId)?.type ?? 'TRENDLINE',
    symbol: 'XAUUSD',
    timeframe: 'M15',
  },
});

const server = jest.fn(
  (input: string, init?: { method?: string; body?: string }) => {
    const url = new URL(input, 'http://localhost');
    const method = init?.method ?? 'GET';
    const body = init?.body
      ? (JSON.parse(init.body) as Record<string, unknown>)
      : {};
    const id = url.pathname.split('/').pop() ?? '';

    if (url.pathname === '/api/drawings' && method === 'GET') {
      return reply(200, { drawings });
    }
    if (url.pathname === '/api/drawings' && method === 'POST') {
      nextId += 1;
      const drawing = { ...body, id: `drawing_${nextId}` } as SavedDrawing;
      drawings.push(drawing);
      return reply(201, { drawing });
    }
    if (url.pathname.startsWith('/api/drawings/') && method === 'PATCH') {
      drawings = drawings.map((d) => (d.id === id ? { ...d, ...body } : d));
      return reply(200, {});
    }
    if (url.pathname.startsWith('/api/drawings/') && method === 'DELETE') {
      drawings = drawings.filter((d) => d.id !== id);
      // the route deletes the drawing's alerts with it
      alerts = alerts.filter((a) => a.drawingId !== id);
      return reply(200, {});
    }
    if (url.pathname === '/api/alerts/line' && method === 'GET') {
      return reply(200, { alerts: alerts.map(listed) });
    }
    if (url.pathname === '/api/alerts/line' && method === 'POST') {
      posted.push(body);
      nextId += 1;
      alerts.push({
        id: `drawing_alert_${nextId}`,
        drawingId: String(body['drawingId']),
        targetLevel: String(body['targetLevel']),
        direction: String(body['direction']),
        name: typeof body['name'] === 'string' ? body['name'] : null,
      });
      return reply(201, {});
    }
    if (url.pathname.startsWith('/api/alerts/line/') && method === 'DELETE') {
      alerts = alerts.filter((a) => a.id !== id);
      return reply(200, {});
    }
    return reply(404, {});
  }
);

let library: Library;
const charts: IChartApi[] = [];

/** The box as `TradingChart` builds it: the chart, and the layer beside it. */
function Harness({
  tool,
  onSelectionChange,
  onAlertableChange,
}: {
  tool: DrawingType | null;
  onSelectionChange?: (hasSelection: boolean) => void;
  onAlertableChange?: (alertable: boolean) => void;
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
    charts.push(chart);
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
      {api && (
        <DrawingLayer
          chart={api.chart}
          series={api.series}
          symbol="XAUUSD"
          timeframe="M15"
          hideToolbar
          externalTool={tool}
          {...(onSelectionChange === undefined ? {} : { onSelectionChange })}
          {...(onAlertableChange === undefined ? {} : { onAlertableChange })}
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

/** The pane's top canvas, where the library hears its own clicks. */
const canvas = (): HTMLCanvasElement => {
  const found = charts[0]?.chartElement().querySelectorAll('canvas')[1];
  if (!found) throw new Error('the chart drew no canvas');
  return found;
};

/** One press and release, with the mouse events the library itself listens to. */
async function click(x: number, y: number): Promise<void> {
  const target = canvas();
  const at = { bubbles: true, button: 0, clientX: x, clientY: y };
  await act(async () => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      target.dispatchEvent(new MouseEvent(type, at));
    }
    await settle(2);
  });
}

/**
 * The library takes a second press within half a second of the last one for half
 * of a double click, and reports no click for it.
 */
const pause = () =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, 600)));

/** A level trendline between two points left of the middle of the chart. */
async function drawTrendline(): Promise<void> {
  await click(200, 150);
  await click(400, 150);
}

const pressKey = async (target: Element | Window, key: string) => {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await settle(2);
  });
};

const askToAdd = async (): Promise<void> => {
  await act(async () => {
    requestAddAlert();
    await settle(2);
  });
};

const createAlert = async (): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Create alert' }));
    await settle(3);
  });
};

beforeAll(() => {
  library = loadRealLibrary();
  // what Radix Select asks of an element, and jsdom does not implement
  Element.prototype.scrollIntoView = () => undefined;
  global.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
});

beforeEach(() => {
  drawings = [];
  alerts = [];
  posted = [];
  nextId = 0;
  server.mockClear();
  global.fetch = server as unknown as typeof fetch;
  process.env[FLAG] = 'true';
  mockUseSession.mockReturnValue({ data: { user: { tier: 'PRO' } } });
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
  charts.length = 0;
  if (flagBefore === undefined) delete process.env[FLAG];
  else process.env[FLAG] = flagBefore;
});

describe('adding a line alert from outside the chart', () => {
  it('creates an alert on the selected trendline and lists it', async () => {
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();

    await askToAdd();
    fireEvent.change(screen.getByLabelText(/Alert Name/), {
      target: { value: 'Break of the line' },
    });
    await createAlert();

    expect(posted).toEqual([
      {
        drawingId: drawings[0]?.id,
        targetLevel: 'line',
        direction: 'either',
        tolerance: 0,
        cooldownSec: 60,
        oneShot: false,
        name: 'Break of the line',
      },
    ]);
    await waitFor(() =>
      expect(screen.getByText('Break of the line')).toBeInTheDocument()
    );
    expect(screen.queryByRole('button', { name: 'Create alert' })).toBeNull();
  });

  it('removes a listed alert', async () => {
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();
    await askToAdd();
    await createAlert();
    const remove = await screen.findByRole('button', { name: 'Delete alert' });

    await act(async () => {
      fireEvent.click(remove);
      await settle(2);
    });

    expect(alerts).toEqual([]);
    expect(
      screen.getByText('No alerts on this chart yet.')
    ).toBeInTheDocument();
  });

  it('drops the alert from the open list when its drawing is deleted', async () => {
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();
    await askToAdd();
    await createAlert();
    await screen.findByRole('button', { name: 'Delete alert' });

    await pressKey(window, 'Delete');

    await waitFor(() =>
      expect(
        screen.getByText('No alerts on this chart yet.')
      ).toBeInTheDocument()
    );
  });

  it('keeps the drawing when Delete is pressed in the alerts list', async () => {
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();
    await askToAdd();
    await createAlert();
    const remove = await screen.findByRole('button', { name: 'Delete alert' });

    await pressKey(remove, 'Delete');

    expect(drawings).toHaveLength(1);
  });

  it('says whether the selected drawing can take an alert', async () => {
    const onAlertableChange = jest.fn();
    const view = await show(
      <Harness tool="TRENDLINE" onAlertableChange={onAlertableChange} />
    );

    await drawTrendline();
    expect(onAlertableChange).toHaveBeenLastCalledWith(true);

    await pressKey(window, 'Delete');
    expect(onAlertableChange).toHaveBeenLastCalledWith(false);

    onAlertableChange.mockClear();
    view.unmount();
    expect(onAlertableChange).toHaveBeenLastCalledWith(false);
  });

  it('takes no alert on a text mark', async () => {
    const onAlertableChange = jest.fn();
    await show(<Harness tool="TEXT" onAlertableChange={onAlertableChange} />);
    await click(300, 150);

    await askToAdd();

    expect(onAlertableChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens nothing for a FREE user with a saved drawing selected', async () => {
    mockUseSession.mockReturnValue({ data: { user: { tier: 'FREE' } } });
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();

    await askToAdd();

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens nothing while line alerts are switched off', async () => {
    delete process.env[FLAG];
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();

    await askToAdd();

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('extending a trendline to the right', () => {
  const extendSwitch = () =>
    screen.queryByRole('switch', { name: 'Extend to the right' });

  const editStyle = async (): Promise<void> => {
    await act(async () => {
      requestStyleEdit();
      await settle(2);
    });
  };

  const extend = async (): Promise<void> => {
    await editStyle();
    await act(async () => {
      fireEvent.click(extendSwitch()!);
      await settle(3);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      await settle(2);
    });
  };

  it('saves the choice in the drawing’s style', async () => {
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();

    await extend();

    expect(drawings[0]?.style['extendRight']).toBe(true);
  });

  it('keeps the line watched after its second point', async () => {
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();
    const later = (drawings[0]?.anchors[1]?.time ?? 0) + 86_400;
    const priceLater = () =>
      levelsForMark(drawings[0] as MarkSnapshot)[0]?.valueAt(later);
    expect(priceLater()).toBeNull();

    await extend();

    expect(priceLater()).toBeCloseTo(drawings[0]!.anchors[0]!.price, 6);
  });

  it('draws the line on past its second point', async () => {
    const onSelectionChange = jest.fn();
    await show(
      <Harness tool="TRENDLINE" onSelectionChange={onSelectionChange} />
    );
    await drawTrendline();
    await pressKey(window, 'Escape');
    await pause();
    await click(600, 150); // past the second point: nothing there yet
    expect(onSelectionChange).toHaveBeenLastCalledWith(false);
    await pause();
    await click(300, 150);
    expect(onSelectionChange).toHaveBeenLastCalledWith(true);

    await extend();
    await pressKey(window, 'Escape');
    expect(onSelectionChange).toHaveBeenLastCalledWith(false);
    await pause();
    await click(600, 150);

    expect(onSelectionChange).toHaveBeenLastCalledWith(true);
  });

  it('can be taken back', async () => {
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();
    await extend();

    await editStyle();
    expect(extendSwitch()).toBeChecked();
    await act(async () => {
      fireEvent.click(extendSwitch()!);
      await settle(3);
    });

    expect(drawings[0]?.style['extendRight']).toBe(false);
  });

  it('is offered for a trendline only', async () => {
    await show(<Harness tool="HLINE" />);
    await click(300, 150);

    await editStyle();

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(extendSwitch()).toBeNull();
  });

  it('is not offered while line alerts are switched off', async () => {
    delete process.env[FLAG];
    await show(<Harness tool="TRENDLINE" />);
    await drawTrendline();

    await editStyle();

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(extendSwitch()).toBeNull();
  });
});
