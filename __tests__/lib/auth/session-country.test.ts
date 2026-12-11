/**
 * @jest-environment node
 */
/**
 * The country of a device session, which the BI dashboards use to place a user with no billing
 * record (every FREE user). It comes from the platform's own header only
 * (`lib/trial/trusted-country.ts`), is a two-letter code, and a request that has none never
 * erases a country already known.
 */

const mockCreate = jest.fn();
const mockUpdateMany = jest.fn();
const mockUpsert = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    userSession: {
      create: (...a: unknown[]) => mockCreate(...a),
      updateMany: (...a: unknown[]) => mockUpdateMany(...a),
      upsert: (...a: unknown[]) => mockUpsert(...a),
    },
  },
}));

// jest.config.js maps `next-auth` and every `next-auth/*` import to one stub.
const mockDecode = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  decode: (...a: unknown[]) => mockDecode(...a),
}));

const mockHeaders = jest.fn();
jest.mock('next/headers', () => ({
  __esModule: true,
  headers: () => mockHeaders(),
  cookies: jest.fn(),
}));

import { recordSessionCountry, trackSession } from '@/lib/auth/session-tracker';
import { startSession } from '@/lib/auth/user-active';

const fromThailand = (): Headers =>
  new Headers({ 'x-vercel-ip-country': 'TH' });

beforeAll(() => {
  process.env['NEXTAUTH_SECRET'] = 'test-secret';
});

beforeEach(() => {
  jest.clearAllMocks();
  mockCreate.mockResolvedValue({ id: 'sess-1' });
  mockUpdateMany.mockResolvedValue({ count: 1 });
  mockUpsert.mockResolvedValue({ id: 'sess-1' });
  mockDecode.mockResolvedValue({ id: 'user-1', sid: 'sess-1' });
});

describe('startSession (a sign-in)', () => {
  const createdData = (): Record<string, unknown> =>
    mockCreate.mock.calls[0][0].data;

  it('stores the country the platform reports', async () => {
    mockHeaders.mockResolvedValue(fromThailand());

    await startSession('user-1');

    expect(createdData()['country']).toBe('TH');
  });

  it('stores no country from a header a client can send', async () => {
    mockHeaders.mockResolvedValue(
      new Headers({ 'cf-ipcountry': 'TH', 'x-country-code': 'TH' })
    );

    await startSession('user-1');

    expect(createdData()['country']).toBeNull();
  });

  it('still writes the row outside a request, without a country', async () => {
    mockHeaders.mockRejectedValue(new Error('outside a request scope'));

    await expect(startSession('user-1')).resolves.toBe('sess-1');

    expect(createdData()['country']).toBeNull();
  });
});

describe('trackSession (the sessions list)', () => {
  const track = (country?: string | null) =>
    trackSession({
      userId: 'user-1',
      sessionToken: 'cookie-1',
      userAgent: 'test-agent',
      ipAddress: '203.0.113.7',
      country,
    });

  it('stores the country on the row of the sign-in', async () => {
    await track('MY');

    expect(mockUpdateMany.mock.calls[0][0].data.country).toBe('MY');
  });

  it('leaves a known country alone when this request has none', async () => {
    await track(null);

    expect(mockUpdateMany.mock.calls[0][0].data).not.toHaveProperty('country');
  });

  it('stores the country for a cookie without a sid, new or already tracked', async () => {
    mockDecode.mockResolvedValue({ id: 'user-1' });

    await track('MY');

    const args = mockUpsert.mock.calls[0][0];
    expect(args.create.country).toBe('MY');
    expect(args.update.country).toBe('MY');
  });

  it('leaves a known country alone for a cookie without a sid', async () => {
    mockDecode.mockResolvedValue({ id: 'user-1' });

    await track(null);

    const args = mockUpsert.mock.calls[0][0];
    expect(args.create).not.toHaveProperty('country');
    expect(args.update).not.toHaveProperty('country');
  });
});

describe('recordSessionCountry (a session minted by operation-service)', () => {
  it("writes only the country, on the user's own active row named by the token", async () => {
    await recordSessionCountry('access-token', fromThailand());

    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: 'sess-1', userId: 'user-1', isActive: true },
      data: { country: 'TH' },
    });
  });

  it('does nothing when the request has no trusted country', async () => {
    await recordSessionCountry('access-token', new Headers());

    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['a token with no sid', { id: 'user-1' }],
    ['a token with no user id', { sid: 'sess-1' }],
    ['a token that decodes to nothing', null],
  ])('does nothing for %s', async (_name, claims) => {
    mockDecode.mockResolvedValue(claims);

    await recordSessionCountry('access-token', fromThailand());

    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it('never fails the caller when the database does', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockUpdateMany.mockRejectedValue(new Error('connection reset'));

    await expect(
      recordSessionCountry('access-token', fromThailand())
    ).resolves.toBeUndefined();

    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
