/**
 * @jest-environment node
 */
/**
 * TA-T3: the Conversions API sender. Identifiers are hashed at send time, a failed send is queued in
 * Redis without the e-mail hash or the address, and a withdrawn visitor is never retried.
 */
jest.mock('@/lib/redis/client', () => {
  const store = new Map<string, string>();
  const queue = new Map<string, number>();
  const redis = {
    set: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    del: jest.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    exists: jest.fn(async (key: string) => (store.has(key) ? 1 : 0)),
    zadd: jest.fn(async (_key: string, score: number, member: string) => {
      queue.set(member, score);
      return 1;
    }),
    zrem: jest.fn(async (_key: string, member: string) =>
      queue.delete(member) ? 1 : 0
    ),
    zrangebyscore: jest.fn(async (_key: string, _min: number, max: number) =>
      [...queue].filter(([, score]) => score <= max).map(([member]) => member)
    ),
    expire: jest.fn(async () => 1),
  };
  return { getRedisClient: () => redis, __store: store, __queue: queue };
});
jest.mock('@/lib/tracking/server/marketing-db', () => ({
  markCapi: jest.fn(async () => true),
  describeDbError: () => 'db error',
}));

import { createHash } from 'crypto';

import {
  CAPI_MAX_ATTEMPTS,
  CAPI_RETRY_KEY,
  buildCapiEvent,
  drainCapiRetries,
  isCapiConfigured,
  markWithdrawn,
  clearWithdrawal,
  isWithdrawn,
  sendAndMarkCapi,
  sha256Hex,
  type CapiEventInput,
} from '@/lib/tracking/server/capi';
import { markCapi } from '@/lib/tracking/server/marketing-db';

const redisMock = jest.requireMock('@/lib/redis/client') as {
  __store: Map<string, string>;
  __queue: Map<string, number>;
  getRedisClient: () => Record<string, jest.Mock>;
};

const sha = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

const VISITOR = '3f2b8c1a-9d7e-4a52-bc0f-6e1d2a9b7c44';
const fetchMock = jest.fn();

function input(overrides: Partial<CapiEventInput> = {}): CapiEventInput {
  return {
    eventName: 'ViewContent',
    eventId: '01939a1e-0000-7000-8000-000000000001',
    eventSourceUrl: 'https://davintrade.app/terminal-ads',
    clientIp: '203.0.113.7',
    userAgent: 'UA/1.0',
    fbp: 'fb.1.1.2',
    fbc: 'fb.1.1.abc',
    countryCode: 'TH',
    ...overrides,
  };
}

function sentBody(call = 0): {
  data: Record<string, never>[];
  access_token: string;
  test_event_code?: string;
} {
  return JSON.parse(String(fetchMock.mock.calls[call]![1].body));
}

const queuedJobs = () =>
  [...redisMock.__queue.keys()].map((member) => JSON.parse(member));

const env = process.env as Record<string, string | undefined>;

beforeEach(() => {
  jest.clearAllMocks();
  redisMock.__store.clear();
  redisMock.__queue.clear();
  env['NEXT_PUBLIC_META_PIXEL_ID'] = '1234567890';
  env['META_CAPI_ACCESS_TOKEN'] = 'test-token';
  delete env['META_TEST_EVENT_CODE'];
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({}),
  });
  global.fetch = fetchMock as never;
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterAll(() => {
  delete env['NEXT_PUBLIC_META_PIXEL_ID'];
  delete env['META_CAPI_ACCESS_TOKEN'];
  delete env['META_TEST_EVENT_CODE'];
});

describe('buildCapiEvent', () => {
  it('hashes the normalised e-mail and the country, and passes the rest through', () => {
    const event = buildCapiEvent(
      input({
        email: '  Jane.Doe@Example.COM ',
        externalIdHash: sha('user-1'),
      }),
      1_700_000_000_000
    );

    expect(sha256Hex('abc')).toBe(sha('abc'));
    expect(event).toEqual({
      event_name: 'ViewContent',
      event_time: 1_700_000_000,
      event_id: '01939a1e-0000-7000-8000-000000000001',
      action_source: 'website',
      event_source_url: 'https://davintrade.app/terminal-ads',
      user_data: {
        external_id: [sha('user-1')],
        em: [sha('jane.doe@example.com')],
        country: [sha('th')],
        client_ip_address: '203.0.113.7',
        client_user_agent: 'UA/1.0',
        fbp: 'fb.1.1.2',
        fbc: 'fb.1.1.abc',
      },
    });
    expect(JSON.stringify(event)).not.toContain('Example');
  });

  it('carries no identity for a signed-out visitor and no custom data without a value', () => {
    const event = buildCapiEvent(input({ countryCode: undefined }));

    expect(event.user_data).not.toHaveProperty('em');
    expect(event.user_data).not.toHaveProperty('external_id');
    expect(event.user_data).not.toHaveProperty('country');
    expect(event).not.toHaveProperty('custom_data');
  });

  it('adds custom data only with a value or a currency', () => {
    expect(
      buildCapiEvent(input({ valueUsd: 29, currency: 'USD' })).custom_data
    ).toEqual({ value: 29, currency: 'USD' });
  });
});

describe('sendAndMarkCapi', () => {
  it('posts to the Graph API with the token in the body, never in the URL, and marks SENT', async () => {
    await expect(sendAndMarkCapi(input(), VISITOR)).resolves.toBe('SENT');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://graph.facebook.com/v26.0/1234567890/events');
    expect(url).not.toContain('test-token');
    expect(init.method).toBe('POST');
    expect(init.signal).toBeDefined();
    expect(sentBody().access_token).toBe('test-token');
    expect(sentBody().data).toHaveLength(1);
    expect(sentBody()).not.toHaveProperty('test_event_code');
    expect(markCapi).toHaveBeenCalledWith(input().eventId, 'SENT', null);
    expect(redisMock.__queue.size).toBe(0);
  });

  it('attaches the test event code when one is set', async () => {
    env['META_TEST_EVENT_CODE'] = 'TEST123';
    await sendAndMarkCapi(input(), VISITOR);

    expect(sentBody().test_event_code).toBe('TEST123');
  });

  it.each([['NEXT_PUBLIC_META_PIXEL_ID'], ['META_CAPI_ACCESS_TOKEN']])(
    'does nothing without %s',
    async (name) => {
      delete env[name];

      expect(isCapiConfigured()).toBe(false);
      await expect(sendAndMarkCapi(input(), VISITOR)).resolves.toBe(
        'NOT_CONFIGURED'
      );
      expect(fetchMock).not.toHaveBeenCalled();
      expect(markCapi).not.toHaveBeenCalled();
    }
  );

  it('sends nothing for a withdrawn visitor', async () => {
    await markWithdrawn(VISITOR);

    await expect(sendAndMarkCapi(input(), VISITOR)).resolves.toBe(
      'SKIPPED_NO_CONSENT'
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(markCapi).toHaveBeenCalledWith(
      input().eventId,
      'SKIPPED_NO_CONSENT',
      null
    );
  });

  it('keeps the withdrawal for 7 days, and an accept clears it', async () => {
    await markWithdrawn(VISITOR);

    expect(redisMock.getRedisClient()['set']).toHaveBeenCalledWith(
      `tracking:withdrawn:${VISITOR}`,
      '1',
      'EX',
      7 * 24 * 60 * 60
    );
    await expect(isWithdrawn(VISITOR)).resolves.toBe(true);
    await clearWithdrawal(VISITOR);
    await expect(isWithdrawn(VISITOR)).resolves.toBe(false);
  });

  it('on failure marks FAILED and queues a job without the e-mail hash or the address', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({}),
    });

    await expect(
      sendAndMarkCapi(
        input({ email: 'jane@example.com', externalIdHash: sha('u') }),
        VISITOR
      )
    ).resolves.toBe('FAILED');

    expect(markCapi).toHaveBeenCalledWith(
      input().eventId,
      'FAILED',
      'HTTP 503'
    );
    const [job] = queuedJobs();
    expect(job).toMatchObject({ visitorToken: VISITOR, attempts: 1 });
    expect(job.event.user_data).toEqual({
      external_id: [sha('u')],
      country: [sha('th')],
      client_user_agent: 'UA/1.0',
      fbp: 'fb.1.1.2',
      fbc: 'fb.1.1.abc',
    });
    const stored = [...redisMock.__queue.keys()][0]!;
    expect(stored).not.toContain('203.0.113.7');
    expect(stored).not.toContain(sha('jane@example.com'));
    expect(stored).not.toContain('test-token');
    expect(redisMock.getRedisClient()['expire']).toHaveBeenCalledWith(
      CAPI_RETRY_KEY,
      7 * 24 * 60 * 60
    );
  });

  it('records the Meta error code, never the message', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error: {
          type: 'OAuthException',
          code: 190,
          message: 'token test-token',
        },
      }),
    });

    await sendAndMarkCapi(input(), VISITOR);

    expect(markCapi).toHaveBeenCalledWith(
      input().eventId,
      'FAILED',
      'HTTP 400 OAuthException 190'
    );
  });

  it('treats a network error as a failure and never throws', async () => {
    fetchMock.mockRejectedValue(
      Object.assign(new Error('timed out'), { name: 'TimeoutError' })
    );

    await expect(sendAndMarkCapi(input(), VISITOR)).resolves.toBe('FAILED');
    expect(markCapi).toHaveBeenCalledWith(
      input().eventId,
      'FAILED',
      'TimeoutError'
    );
    expect(redisMock.__queue.size).toBe(1);
  });

  it('still reports the outcome when marking it fails', async () => {
    (markCapi as jest.Mock).mockRejectedValueOnce(new Error('db down'));

    await expect(sendAndMarkCapi(input(), VISITOR)).resolves.toBe('SENT');
  });
});

describe('drainCapiRetries', () => {
  const DAY = 24 * 60 * 60 * 1000;

  async function queueOneFailure(now = Date.now()): Promise<void> {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    await sendAndMarkCapi(input(), VISITOR, now);
    jest.mocked(markCapi).mockClear();
    fetchMock.mockClear();
  }

  it('re-sends a due job and marks it SENT', async () => {
    const start = Date.now();
    await queueOneFailure(start);
    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    const summary = await drainCapiRetries(start + DAY);

    expect(summary).toEqual({
      sent: 1,
      failed: 0,
      skipped: 0,
      expired: 0,
    });
    expect(markCapi).toHaveBeenCalledWith(input().eventId, 'SENT', null);
    expect(redisMock.__queue.size).toBe(0);
  });

  it('leaves a job that is not due yet', async () => {
    const start = Date.now();
    await queueOneFailure(start);

    await drainCapiRetries(start + 1000);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(redisMock.__queue.size).toBe(1);
  });

  it(`stops after ${CAPI_MAX_ATTEMPTS} attempts in all`, async () => {
    const start = Date.now();
    await queueOneFailure(start);
    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({}),
    });

    for (let day = 1; day <= 6; day += 1) {
      await drainCapiRetries(start + day * DAY);
    }

    expect(CAPI_MAX_ATTEMPTS).toBe(5);
    expect(fetchMock).toHaveBeenCalledTimes(4); // plus the first send
    expect(redisMock.__queue.size).toBe(0);
  });

  it('drops a job older than 7 days without sending it', async () => {
    const start = Date.now();
    await queueOneFailure(start);

    const summary = await drainCapiRetries(start + 7 * DAY);

    expect(summary.expired).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(redisMock.__queue.size).toBe(0);
  });

  it('marks a withdrawn visitor SKIPPED_NO_CONSENT and never sends', async () => {
    const start = Date.now();
    await queueOneFailure(start);
    await markWithdrawn(VISITOR);

    const summary = await drainCapiRetries(start + DAY);

    expect(summary.skipped).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(markCapi).toHaveBeenCalledWith(
      input().eventId,
      'SKIPPED_NO_CONSENT',
      null
    );
    expect(redisMock.__queue.size).toBe(0);
  });

  it('does not send a job another run has already claimed', async () => {
    const start = Date.now();
    await queueOneFailure(start);
    redisMock.getRedisClient()['zrem']!.mockResolvedValueOnce(0);

    await drainCapiRetries(start + DAY);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the queue when the sender is not configured', async () => {
    const start = Date.now();
    await queueOneFailure(start);
    delete env['META_CAPI_ACCESS_TOKEN'];

    await drainCapiRetries(start + DAY);

    expect(redisMock.__queue.size).toBe(1);
  });
});
