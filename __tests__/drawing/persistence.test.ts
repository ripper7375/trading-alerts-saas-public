/**
 * Tests for drawing persistence: load-seeding + diff-based autosave with
 * local->server id mapping. Uses an injected fetch mock.
 */

import type { MarkSnapshot } from '@/components/charts/drawing/geometry';
import { createDrawingPersistence } from '@/components/charts/drawing/persistence';

type Call = { url: string; method: string; body?: unknown };

function mockFetch(serverIdSeq: string[], loadRows: unknown[] = []) {
  const calls: Call[] = [];
  let seq = 0;
  const fn = async (
    url: string,
    init?: { method?: string; body?: string }
  ): Promise<{ ok: boolean; json: () => Promise<unknown> }> => {
    const method = init?.method ?? 'GET';
    calls.push({
      url,
      method,
      body: init?.body ? JSON.parse(init.body) : undefined,
    });
    if (method === 'GET') {
      return { ok: true, json: async () => ({ drawings: loadRows }) };
    }
    if (method === 'POST') {
      const id = serverIdSeq[seq] ?? `srv_${seq}`;
      seq += 1;
      return { ok: true, json: async () => ({ drawing: { id } }) };
    }
    return { ok: true, json: async () => ({ success: true }) };
  };
  return { fn, calls };
}

const style = { color: '#2962FF', lineWidth: 2, lineStyle: 'solid' as const };
function hline(id: string, price: number): MarkSnapshot {
  return { id, type: 'HLINE', anchors: [{ time: 0, price }], style };
}

describe('drawing persistence', () => {
  it('POSTs a new mark and maps its server id for later update/delete', async () => {
    const { fn, calls } = mockFetch(['srv_1']);
    const p = createDrawingPersistence('XAUUSD', 'M10', fn);

    await p.sync([hline('local_1', 1980)]); // create
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    await p.sync([hline('local_1', 1990)]); // update (same local id)
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.url).toBe('/api/drawings/srv_1'); // mapped to server id

    await p.sync([]); // delete
    const del = calls.find((c) => c.method === 'DELETE');
    expect(del?.url).toBe('/api/drawings/srv_1');
  });

  it('does not re-create a mark when nothing changed', async () => {
    const { fn, calls } = mockFetch(['srv_1']);
    const p = createDrawingPersistence('XAUUSD', 'M10', fn);
    await p.sync([hline('local_1', 1980)]);
    await p.sync([hline('local_1', 1980)]); // identical -> no-op
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
  });

  it('load() seeds known state so loaded marks are not re-created', async () => {
    const rows = [
      { id: 'srv_A', type: 'HLINE', anchors: [{ time: 0, price: 100 }], style },
    ];
    const { fn, calls } = mockFetch([], rows);
    const p = createDrawingPersistence('XAUUSD', 'M10', fn);

    const loaded = await p.load();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.id).toBe('srv_A');

    // First edit emits the full list (incl. loaded mark) — must not POST it.
    await p.sync([{ ...hline('srv_A', 100) }]);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    // Editing the loaded mark issues a PATCH against its server id.
    await p.sync([hline('srv_A', 105)]);
    expect(calls.find((c) => c.method === 'PATCH')?.url).toBe(
      '/api/drawings/srv_A'
    );
  });
});

/**
 * The style editor saves on every keystroke. Two requests for one drawing in
 * flight can reach the server in either order, and the older label would stay.
 */
describe('drawing persistence with edits in quick succession', () => {
  /** A server whose PATCH stays open until the test answers it. */
  function slowServer() {
    const patched: string[] = [];
    const posted: string[] = [];
    const answers: (() => void)[] = [];
    const fn = async (
      _url: string,
      init?: { method?: string; body?: string }
    ): Promise<{ ok: boolean; json: () => Promise<unknown> }> => {
      if (init?.method === 'POST') {
        posted.push(JSON.parse(init.body ?? '{}').style.text);
        const id = `srv_${posted.length}`;
        return { ok: true, json: async () => ({ drawing: { id } }) };
      }
      if (init?.method === 'PATCH') {
        patched.push(JSON.parse(init.body ?? '{}').style.text);
        await new Promise<void>((resolve) => answers.push(resolve));
      }
      return { ok: true, json: async () => ({ success: true }) };
    };
    const answer = (): void => answers.shift()?.();
    return { fn, patched, posted, answer };
  }

  const label = (id: string, text: string): MarkSnapshot => ({
    ...hline(id, 1980),
    type: 'TEXT',
    style: { ...style, text },
  });

  const idle = (): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, 0));

  it('holds a later save back until the earlier one is answered', async () => {
    const server = slowServer();
    const p = createDrawingPersistence('XAUUSD', 'M15', server.fn);
    await p.sync([label('local_1', 'S')]);

    const saves = [p.sync([label('local_1', 'Su')])];
    await idle();
    saves.push(p.sync([label('local_1', 'Sup')]));
    saves.push(p.sync([label('local_1', 'Supp')]));
    await idle();
    expect(server.patched).toEqual(['Su']);

    server.answer();
    await idle();
    // only the latest of the edits that waited is sent
    expect(server.patched).toEqual(['Su', 'Supp']);

    server.answer();
    await Promise.all(saves);
  });

  it('knows the server id of a mark whose save is still waiting', async () => {
    const server = slowServer();
    const p = createDrawingPersistence('XAUUSD', 'M15', server.fn);
    await p.sync([label('local_1', 'a')]);
    const first = p.sync([label('local_1', 'b')]);
    await idle();

    const second = p.sync([label('local_1', 'b'), label('local_2', 'new')]);
    const id = p.resolveServerId('local_2');
    server.answer();

    await expect(id).resolves.toBe('srv_2');
    await Promise.all([first, second]);
  });
});
