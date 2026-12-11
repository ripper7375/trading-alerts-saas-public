/**
 * TA-P3: POST /api/ads/preview/used sets the 365-day `dt_tads_used` cookie, is rate-limited per
 * client address, and fails open when Redis is down.
 */
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: jest.fn(),
}));
jest.mock('@/lib/auth/auth-throttle', () => ({
  clientIp: jest.fn(() => '203.0.113.7'),
}));

import { NextRequest } from 'next/server';

import {
  POST,
  PREVIEW_USED_RATE_LIMIT,
} from '@/app/api/ads/preview/used/route';
import { checkRateLimit } from '@/lib/rate-limit';

function postRequest(): NextRequest {
  return new NextRequest('http://localhost:3000/api/ads/preview/used', {
    method: 'POST',
  });
}

const OK = { success: true, limit: 30, remaining: 29, reset: 0 };

describe('POST /api/ads/preview/used', () => {
  const env = process.env as Record<string, string | undefined>;
  const originalEnv = env['NODE_ENV'];

  beforeEach(() => {
    jest.clearAllMocks();
    (checkRateLimit as jest.Mock).mockResolvedValue(OK);
  });

  afterEach(() => {
    env['NODE_ENV'] = originalEnv;
  });

  it('answers 204 with no body and sets dt_tads_used=1 for 365 days', async () => {
    const response = await POST(postRequest());

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    const cookie = response.cookies.get('dt_tads_used');
    expect(cookie?.value).toBe('1');
    const header = response.headers.get('set-cookie') ?? '';
    expect(header).toContain('Max-Age=31536000');
    expect(header).toContain('Path=/');
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=lax/i);
    expect(header).not.toMatch(/;\s*Secure/i);
  });

  it('adds Secure in production', async () => {
    env['NODE_ENV'] = 'production';

    const response = await POST(postRequest());

    expect(response.headers.get('set-cookie')).toMatch(/;\s*Secure/i);
  });

  it('rate-limits per client address', async () => {
    await POST(postRequest());

    expect(checkRateLimit).toHaveBeenCalledWith(
      '203.0.113.7',
      PREVIEW_USED_RATE_LIMIT
    );
  });

  it('answers 429 without the cookie once the limit is hit', async () => {
    (checkRateLimit as jest.Mock).mockResolvedValue({
      ...OK,
      success: false,
      remaining: 0,
    });

    const response = await POST(postRequest());

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('3600');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('fails open when the limiter is unavailable (the cookie only blocks the visitor themself)', async () => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    (checkRateLimit as jest.Mock).mockRejectedValue(new Error('redis down'));

    const response = await POST(postRequest());

    expect(response.status).toBe(204);
    expect(response.cookies.get('dt_tads_used')?.value).toBe('1');
    warn.mockRestore();
  });
});
