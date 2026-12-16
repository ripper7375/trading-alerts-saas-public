/**
 * WS-23 (D-25): the browser watches its own /api/ answers for a 401, so the
 * support-chat socket can be closed when the session is gone.
 */
import { observeUnauthorizedResponses } from '@/lib/chat/unauthorized-observer';

const originalFetch = window.fetch;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function answer(status: number, body?: unknown): Response {
  return new Response(
    typeof body === 'string' ? body : JSON.stringify(body ?? {}),
    { status }
  );
}

let network: jest.Mock;
let onUnauthorized: jest.Mock;
let stop: () => void;

beforeEach(() => {
  network = jest.fn(async () => answer(200));
  window.fetch = network as unknown as typeof fetch;
  onUnauthorized = jest.fn();
  stop = observeUnauthorizedResponses(onUnauthorized);
});

afterEach(() => {
  stop();
  window.fetch = originalFetch;
});

async function request(
  input: Parameters<typeof fetch>[0],
  response: Response
): Promise<Response> {
  network.mockResolvedValueOnce(response);
  const received = await window.fetch(input);
  await flush();
  return received;
}

describe('observeUnauthorizedResponses', () => {
  it.each([
    ['a plain 401', { error: 'Unauthorized' }],
    ['SESSION_REVOKED', { error: 'SESSION_REVOKED' }],
    ['an empty body', ''],
  ])('reports %s from a same-origin /api/ route', async (_name, body) => {
    await request('/api/notifications', answer(401, body));
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('ignores the expected NO_REFRESH_TOKEN answer of the refresh probe', async () => {
    await request(
      '/api/auth/token-refresh',
      answer(401, { error: 'NO_REFRESH_TOKEN', message: 'Not authenticated' })
    );
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it.each([
    ['SESSION_REVOKED', { error: 'SESSION_REVOKED' }],
    ['another refusal', { error: 'INVALID_REFRESH_TOKEN' }],
    ['a body that is not JSON', '<html>'],
  ])('reports %s from the refresh probe', async (_name, body) => {
    await request('/api/auth/token-refresh', answer(401, body));
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('ignores the NO_REFRESH_TOKEN code only on the refresh probe itself', async () => {
    await request('/api/alerts', answer(401, { error: 'NO_REFRESH_TOKEN' }));
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it.each([200, 403, 500])('ignores status %d', async (status) => {
    await request('/api/alerts', answer(status));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it.each([
    'https://elsewhere.example/api/alerts',
    '/en/api-docs',
    '/apiary',
    '/login',
  ])('ignores a 401 from %s', async (url) => {
    await request(url, answer(401));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('reads the path of a URL or Request input as well', async () => {
    await request(new URL('/api/alerts', window.location.href), answer(401));
    await request(
      new Request(new URL('/api/alerts', window.location.href)),
      answer(401)
    );
    expect(onUnauthorized).toHaveBeenCalledTimes(2);
  });

  it('hands the caller the same response with its body unread', async () => {
    const response = answer(401, { error: 'NO_REFRESH_TOKEN' });
    const received = await request('/api/auth/token-refresh', response);

    expect(received).toBe(response);
    await expect(received.json()).resolves.toEqual({
      error: 'NO_REFRESH_TOKEN',
    });
  });

  it('passes the arguments through and lets a network error reach the caller', async () => {
    const init = { method: 'POST' };
    await window.fetch('/api/alerts', init);
    expect(network).toHaveBeenLastCalledWith('/api/alerts', init);

    network.mockRejectedValueOnce(new TypeError('offline'));
    await expect(window.fetch('/api/alerts')).rejects.toThrow('offline');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('puts the previous fetch back when it stops', () => {
    stop();
    expect(window.fetch).toBe(network);
  });

  it('keeps a later wrapper in place and goes quiet underneath it', async () => {
    const observed = window.fetch;
    const later = jest.fn((...args: Parameters<typeof fetch>) =>
      observed(...args)
    );
    window.fetch = later;

    stop();
    expect(window.fetch).toBe(later);
    await request('/api/alerts', answer(401));
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});
