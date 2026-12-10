/**
 * @jest-environment node
 */
/**
 * TA-T3: the `app_ingest` client calls the three SQL functions with parameters and nothing else, and
 * does nothing when `MARKETING_DB_INGEST_URL` is unset.
 */
const mockQuery = jest.fn();
const mockPool = jest.fn(() => ({ query: mockQuery, on: jest.fn() }));

jest.mock('pg', () => ({ Pool: mockPool }));

const env = process.env as Record<string, string | undefined>;

function load(): typeof import('@/lib/tracking/server/marketing-db') {
  let loaded!: typeof import('@/lib/tracking/server/marketing-db');
  jest.isolateModules(() => {
    loaded = require('@/lib/tracking/server/marketing-db');
  });
  return loaded;
}

beforeEach(() => {
  jest.clearAllMocks();
  delete (globalThis as { marketingIngestPool?: unknown }).marketingIngestPool;
  delete env['MARKETING_DB_INGEST_URL'];
});

afterAll(() => {
  delete env['MARKETING_DB_INGEST_URL'];
});

describe('without MARKETING_DB_INGEST_URL', () => {
  it('opens no pool and answers every call quietly', async () => {
    const db = load();

    expect(db.isMarketingDbConfigured()).toBe(false);
    await expect(db.recordConsent({ visitorToken: 'x' })).resolves.toBe(false);
    await expect(db.recordEvent({ eventId: 'x' })).resolves.toBeNull();
    await expect(db.markCapi('x', 'SENT', null)).resolves.toBe(false);
    expect(mockPool).not.toHaveBeenCalled();
  });
});

describe('with it', () => {
  beforeEach(() => {
    env['MARKETING_DB_INGEST_URL'] = 'postgres://placeholder';
  });

  it('makes one small pool and calls only the three functions, with parameters', async () => {
    const db = load();
    mockQuery
      .mockResolvedValueOnce({ rows: [{}] })
      .mockResolvedValueOnce({
        rows: [
          {
            result: {
              eventCreated: true,
              capiDue: true,
              highIntentCrossed: false,
            },
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ updated: true }] });

    await db.recordConsent({ visitorToken: "a'; drop" });
    await expect(db.recordEvent({ eventId: 'e1' })).resolves.toEqual({
      eventCreated: true,
      capiDue: true,
      highIntentCrossed: false,
    });
    await expect(db.markCapi('e1', 'FAILED', 'HTTP 500')).resolves.toBe(true);

    expect(mockPool).toHaveBeenCalledTimes(1);
    expect(mockPool).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionString: 'postgres://placeholder',
        max: 3,
      })
    );
    expect(mockQuery.mock.calls).toEqual([
      [
        'SELECT marketing.record_consent_v1($1::jsonb)',
        [JSON.stringify({ visitorToken: "a'; drop" })],
      ],
      [
        'SELECT marketing.record_event_v1($1::jsonb) AS result',
        [JSON.stringify({ eventId: 'e1' })],
      ],
      [
        'SELECT marketing.mark_capi_v1($1, $2, $3) AS updated',
        ['e1', 'FAILED', 'HTTP 500'],
      ],
    ]);
  });

  it('lets a database error reach the caller', async () => {
    const db = load();
    mockQuery.mockRejectedValueOnce(
      Object.assign(new Error('bad'), { code: '22023' })
    );

    await expect(db.recordEvent({})).rejects.toMatchObject({ code: '22023' });
    expect(db.isInvalidPayloadError({ code: '22023' })).toBe(true);
    expect(db.isInvalidPayloadError(new Error('x'))).toBe(false);
  });
});
