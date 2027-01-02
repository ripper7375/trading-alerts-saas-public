/**
 * @jest-environment node
 */
/**
 * UB-7c1: an API address that does not exist is answered by our own code, with the same short 404
 * for every method, and is handed on to be reported.
 */

const mockReport = jest.fn();

jest.mock('@/lib/security/user-ban/unknown-path', () => ({
  reportUnknownPath: (...a: unknown[]) => mockReport(...a),
}));

import * as route from '@/app/api/[...unknown]/route';

const METHODS = [
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
] as const;

const call = (method: (typeof METHODS)[number], segments: string[]) => {
  const request = new Request(
    `https://davintrade.app/api/${segments.join('/')}?x=1`,
    { method }
  );
  return {
    request,
    answer: route[method](request, {
      params: Promise.resolve({ unknown: segments }),
    }),
  };
};

beforeEach(() => jest.clearAllMocks());

describe('the catch-all API route', () => {
  it.each(METHODS)('answers 404 to %s', async (method) => {
    const { request, answer } = call(method, ['no', 'such', 'thing']);
    const response = await answer;
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: 'Not found' });
    expect(mockReport).toHaveBeenCalledWith(request, '/api/no/such/thing');
  });

  it('does not repeat the address in its answer', async () => {
    const { answer } = call('POST', ['quite-unique-address']);
    await expect((await answer).text()).resolves.not.toContain('unique');
  });
});
