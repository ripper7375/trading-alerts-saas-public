/**
 * @jest-environment node
 */

/**
 * View Bonus v2 M3: the three YouTube OAuth routes. The guard, the limiter and the connection ops
 * are fakes; what is pinned is the order, the switch, the state check before anything is exchanged,
 * and that no code, token or provider message reaches the response.
 */

jest.mock('server-only', () => ({}));

const mockGuard = jest.fn();
jest.mock('@/lib/reseller/guard', () => ({
  requireReseller: (...a: unknown[]) => mockGuard(...a),
}));
const mockRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockRateLimit(...a),
}));
jest.mock('@/lib/auth/session', () => ({ requireAdmin: jest.fn() }));
const mockStart = jest.fn();
const mockConsume = jest.fn();
const mockComplete = jest.fn();
const mockDisconnect = jest.fn();
jest.mock('@/lib/reseller/youtube-connection-ops', () => ({
  startYouTubeConnect: (...a: unknown[]) => mockStart(...a),
  consumeOAuthState: (...a: unknown[]) => mockConsume(...a),
  completeYouTubeConnect: (...a: unknown[]) => mockComplete(...a),
  disconnectYouTube: (...a: unknown[]) => mockDisconnect(...a),
}));
const mockEnabled = jest.fn(() => true);
const mockUsable = jest.fn(() => true);
jest.mock('@/lib/reseller/youtube-config', () => ({
  isYouTubeApiEnabled: () => mockEnabled(),
  isYouTubeApiUsable: () => mockUsable(),
}));

import { NextRequest } from 'next/server';

import { GET as callback } from '@/app/api/reseller/integrations/youtube/callback/route';
import { GET as connect } from '@/app/api/reseller/integrations/youtube/connect/route';
import { DELETE as disconnect } from '@/app/api/reseller/integrations/youtube/route';
import { AuthError } from '@/lib/auth/errors';
import { YouTubeApiError } from '@/lib/reseller/youtube-api';

const ORIGIN = 'https://www.example.test';
const returned = (query: string) =>
  callback(
    new NextRequest(
      `${ORIGIN}/api/reseller/integrations/youtube/callback${query}`
    )
  );
const landing = (response: Response): string =>
  response.headers.get('location') ?? '';

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockGuard.mockResolvedValue({
    session: { user: { id: 'u1' } },
    reseller: { id: 'r1' },
  });
  mockRateLimit.mockResolvedValue({ success: true });
  mockEnabled.mockReturnValue(true);
  mockUsable.mockReturnValue(true);
  mockConsume.mockResolvedValue(true);
  mockStart.mockResolvedValue('https://accounts.google.com/o/oauth2/v2/auth?x');
});

describe('connect', () => {
  it("redirects to Google for the session's reseller, never cached", async () => {
    const response = await connect();
    expect(response.status).toBe(302);
    expect(landing(response)).toContain('accounts.google.com');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockStart).toHaveBeenCalledWith('r1');
  });

  it.each([
    ['off', () => mockEnabled.mockReturnValue(false), 404],
    ['misconfigured', () => mockUsable.mockReturnValue(false), 503],
    [
      'over budget',
      () => mockRateLimit.mockResolvedValue({ success: false, reset: 1 }),
      429,
    ],
    [
      'not a reseller',
      () =>
        mockGuard.mockRejectedValue(
          new AuthError('Not found', 'NOT_FOUND', 404)
        ),
      404,
    ],
  ])('mints no state when %s', async (_name, arrange, status) => {
    arrange();
    const response = await connect();
    expect(response.status).toBe(status);
    expect(mockStart).not.toHaveBeenCalled();
  });
});

describe('callback', () => {
  it('consumes the state, then exchanges, then redirects cleanly', async () => {
    const response = await returned('?state=s1&code=secret-code');
    expect(mockConsume).toHaveBeenCalledWith('s1', 'r1');
    expect(mockComplete).toHaveBeenCalledWith('r1', 'secret-code', null);
    expect(response.status).toBe(303);
    expect(landing(response)).toBe(
      `${ORIGIN}/reseller/dashboard?youtube=connected`
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('exchanges nothing for a mismatched or replayed state', async () => {
    mockConsume.mockResolvedValue(false);
    const response = await returned('?state=old&code=c');
    expect(landing(response)).toContain('youtube=invalid_state');
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it('reports a refused consent', async () => {
    const response = await returned('?state=s1&error=access_denied');
    expect(landing(response)).toContain('youtube=denied');
    expect(mockComplete).not.toHaveBeenCalled();
  });

  it.each([
    [new YouTubeApiError('SCOPES_MISSING'), 'scopes'],
    [new YouTubeApiError('NO_CHANNEL'), 'no_channel'],
    [new YouTubeApiError('INVALID_GRANT'), 'failed'],
    [new Error('boom secret-code'), 'failed'],
  ])('turns %s into a fixed word', async (error, word) => {
    mockComplete.mockRejectedValue(error);
    const response = await returned('?state=s1&code=secret-code');
    expect(landing(response)).toBe(
      `${ORIGIN}/reseller/dashboard?youtube=${word}`
    );
    expect(
      JSON.stringify((console.error as jest.Mock).mock.calls)
    ).not.toContain('secret-code');
  });

  it('does not read the state while the feature is off', async () => {
    mockEnabled.mockReturnValue(false);
    const response = await returned('?state=s1&code=c');
    expect(response.status).toBe(404);
    expect(mockConsume).not.toHaveBeenCalled();
  });
});

describe('disconnect', () => {
  const request = () =>
    new NextRequest(`${ORIGIN}/api/reseller/integrations/youtube`, {
      method: 'DELETE',
    });

  it("disconnects the session's reseller, even with the feature off", async () => {
    mockEnabled.mockReturnValue(false);
    const response = await disconnect(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ connected: false });
    expect(mockDisconnect).toHaveBeenCalledWith('r1', {
      actorId: 'u1',
      actorRole: 'RESELLER',
      ipAddress: null,
    });
  });

  it('does nothing for someone who is not a reseller', async () => {
    mockGuard.mockRejectedValue(new AuthError('Not found', 'NOT_FOUND', 404));
    const response = await disconnect(request());
    expect(response.status).toBe(404);
    expect(mockDisconnect).not.toHaveBeenCalled();
  });
});
