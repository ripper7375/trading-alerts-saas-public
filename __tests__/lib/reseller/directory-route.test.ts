/**
 * @jest-environment node
 */

/**
 * GET /api/reseller/directory (Milestone 6d): the program switch, the rate limit, the query
 * validation, the cache and robots headers, and that the body carries only what the directory
 * library returned (nothing is added in the route).
 */

import { NextRequest } from 'next/server';

jest.mock('server-only', () => ({}));

let programEnabled = true;
let reviewsEnabled = false;
jest.mock('@/lib/reseller/config', () => ({
  isResellerProgramEnabled: jest.fn(async () => programEnabled),
  isResellerReviewsEnabled: jest.fn(async () => reviewsEnabled),
}));

const checkRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: unknown[]) => checkRateLimit(...args),
}));

const searchDirectory = jest.fn();
jest.mock('@/lib/reseller/directory', () => ({
  ...jest.requireActual('@/lib/reseller/directory'),
  searchDirectory: (...args: unknown[]) => searchDirectory(...args),
}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

import {
  DIRECTORY_CACHE_CONTROL,
  DIRECTORY_RATE_LIMIT,
  GET,
} from '@/app/api/reseller/directory/route';

function get(
  query = '',
  headers: Record<string, string> = { 'x-real-ip': '203.0.113.7' }
): NextRequest {
  return new NextRequest(
    `http://localhost:3000/api/reseller/directory${query}`,
    {
      headers,
    }
  );
}

const PAGE = {
  mode: 'browse',
  items: [{ partnerHandle: 'TONY', country: 'TH', status: 'VERIFIED_ACTIVE' }],
  page: 1,
  pageSize: 24,
  total: 1,
  totalPages: 1,
};

beforeEach(() => {
  jest.clearAllMocks();
  programEnabled = true;
  reviewsEnabled = false;
  checkRateLimit.mockResolvedValue({ success: true });
  searchDirectory.mockResolvedValue(PAGE);
});

describe('GET /api/reseller/directory', () => {
  it('answers a public request without a session, cacheable at the edge and never indexed', async () => {
    const response = await GET(get('?country=th'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(DIRECTORY_CACHE_CONTROL);
    expect(DIRECTORY_CACHE_CONTROL).toBe(
      'public, s-maxage=60, stale-while-revalidate=120'
    );
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    await expect(response.json()).resolves.toEqual({ enabled: true, ...PAGE });
    expect(searchDirectory.mock.calls[0][0]).toEqual({
      country: 'TH',
      page: 1,
      pageSize: 24,
      sort: 'handle',
    });
    expect(searchDirectory.mock.calls[0][2]).toEqual({ reviews: false });
  });

  it('asks for ratings only while reviews are on', async () => {
    reviewsEnabled = true;

    await GET(get('?sort=rating'));

    expect(searchDirectory.mock.calls[0][0]).toMatchObject({ sort: 'rating' });
    expect(searchDirectory.mock.calls[0][2]).toEqual({ reviews: true });
  });

  it('is off (404, never cached) when the reseller program is off, and reads nothing', async () => {
    programEnabled = false;

    const response = await GET(get());

    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      code: 'RESELLER_PROGRAM_DISABLED',
    });
    expect(searchDirectory).not.toHaveBeenCalled();
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it('rate-limits per client address and answers 429 without reading the database', async () => {
    checkRateLimit.mockResolvedValue({ success: false });

    const response = await GET(get());

    expect(checkRateLimit).toHaveBeenCalledWith(
      '203.0.113.7',
      DIRECTORY_RATE_LIMIT
    );
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(searchDirectory).not.toHaveBeenCalled();
  });

  it('fails open when Redis is down (the data is public by design)', async () => {
    checkRateLimit.mockRejectedValue(new Error('redis down'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const response = await GET(get());

    expect(response.status).toBe(200);
    warn.mockRestore();
  });

  it.each([
    '?country=THA',
    '?page=0',
    '?page=501',
    '?pageSize=25',
    '?q=%25',
    '?q=' + 'x'.repeat(65),
    '?surprise=1',
  ])('refuses the query %s with a 400 and reads nothing', async (query) => {
    const response = await GET(get(query));

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(searchDirectory).not.toHaveBeenCalled();
  });

  it('passes the handle query to the library untouched (the library strips the @)', async () => {
    await GET(get('?q=%40Tony&page=2&pageSize=12'));

    expect(searchDirectory.mock.calls[0][0]).toEqual({
      q: '@Tony',
      page: 2,
      pageSize: 12,
      sort: 'handle',
    });
  });

  it('answers 500 with a fixed body and never the cause or the query', async () => {
    searchDirectory.mockRejectedValue(new Error('secret SQL detail @TONY'));
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});

    const response = await GET(get('?q=@tony'));
    const body = JSON.stringify(await response.json());

    expect(response.status).toBe(500);
    expect(body).not.toMatch(/secret|SQL|tony/i);
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/secret|tony/i);
    error.mockRestore();
  });

  it('uses a shared bucket when no address is known, rather than skipping the limit', async () => {
    await GET(get('', {}));
    expect(checkRateLimit.mock.calls[0][0]).toBe('unknown');
  });
});
