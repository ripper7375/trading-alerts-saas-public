import { createHash } from 'crypto';

import { Logger } from '@nestjs/common';

import type { MarketingDbService } from './marketing-db.service';
import {
  MetaSubscribeCapiService,
  type SubscribeCapiInput,
} from './meta-subscribe-capi.service';

const sha = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

const ENV = [
  'META_PIXEL_ID',
  'NEXT_PUBLIC_META_PIXEL_ID',
  'META_CAPI_ACCESS_TOKEN',
  'META_TEST_EVENT_CODE',
] as const;

const INPUT: SubscribeCapiInput = {
  eventId: `Subscribe:${sha('in_1')}`,
  externalIdHash: sha('user_1'),
  email: '  Ada@Example.com ',
  amountPaid: 29,
  currency: 'USD',
  sourceDomain: 'davintrade.app',
  countryCode: 'TH',
  fbp: 'fb.1.1.1',
  fbc: 'fb.1.1.click',
};

describe('MetaSubscribeCapiService', () => {
  const original = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  let markCapi: jest.Mock;
  let fetchMock: jest.SpiedFunction<typeof fetch>;
  let warnings: unknown[][];
  let service: MetaSubscribeCapiService;

  beforeEach(() => {
    for (const key of ENV) delete process.env[key];
    process.env['META_PIXEL_ID'] = ' 111222333 ';
    process.env['META_CAPI_ACCESS_TOKEN'] = ' test-token ';
    markCapi = jest.fn().mockResolvedValue(true);
    fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));
    warnings = [];
    jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation((...args: unknown[]) => {
        warnings.push(args);
      });
    service = new MetaSubscribeCapiService({
      markCapi,
    } as unknown as MarketingDbService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const key of ENV) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  });

  function sent(): { url: string; init: RequestInit; body: any } {
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    return { url, init, body: JSON.parse(init.body as string) };
  }

  it.each(['META_PIXEL_ID', 'META_CAPI_ACCESS_TOKEN'])(
    'sends and marks nothing without %s',
    async (key) => {
      delete process.env[key];

      await expect(service.sendSubscribeCapi(INPUT)).resolves.toBe(
        'NOT_CONFIGURED'
      );

      expect(fetchMock).not.toHaveBeenCalled();
      expect(markCapi).not.toHaveBeenCalled();
    }
  );

  it('accepts the pixel id under its public name', async () => {
    delete process.env['META_PIXEL_ID'];
    process.env['NEXT_PUBLIC_META_PIXEL_ID'] = '999';

    await service.sendSubscribeCapi(INPUT);

    expect(sent().url).toBe('https://graph.facebook.com/v26.0/999/events');
  });

  it('posts one Subscribe with hashed identifiers and the amount, then marks it SENT', async () => {
    const before = Math.floor(Date.now() / 1000);

    await expect(service.sendSubscribeCapi(INPUT)).resolves.toBe('SENT');

    const { url, init, body } = sent();
    expect(url).toBe('https://graph.facebook.com/v26.0/111222333/events');
    expect(init.method).toBe('POST');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(body).toEqual({
      access_token: 'test-token',
      data: [
        {
          event_name: 'Subscribe',
          event_time: expect.any(Number),
          event_id: INPUT.eventId,
          action_source: 'website',
          event_source_url: 'https://davintrade.app/pricing',
          user_data: {
            external_id: [sha('user_1')],
            em: [sha('ada@example.com')],
            country: [sha('th')],
            fbp: 'fb.1.1.1',
            fbc: 'fb.1.1.click',
          },
          custom_data: { value: 29, currency: 'USD' },
        },
      ],
    });
    expect(body.data[0].event_time).toBeGreaterThanOrEqual(before);
    expect(init.body as string).not.toMatch(/ada@example\.com/i);
    expect(markCapi).toHaveBeenCalledWith(INPUT.eventId, 'SENT', null);
  });

  it('leaves out what the session did not have', async () => {
    await service.sendSubscribeCapi({
      ...INPUT,
      countryCode: null,
      fbp: null,
      fbc: undefined,
    });

    expect(Object.keys(sent().body.data[0].user_data)).toEqual([
      'external_id',
      'em',
    ]);
  });

  it('adds the test event code when one is set', async () => {
    process.env['META_TEST_EVENT_CODE'] = 'TEST123';

    await service.sendSubscribeCapi(INPUT);

    expect(sent().body.test_event_code).toBe('TEST123');
  });

  it('marks a refusal FAILED with status and codes, never Meta’s message', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            type: 'OAuthException',
            code: 190,
            message: 'Invalid token test-token',
          },
        }),
        { status: 400 }
      )
    );

    await expect(service.sendSubscribeCapi(INPUT)).resolves.toBe('FAILED');

    expect(markCapi).toHaveBeenCalledWith(
      INPUT.eventId,
      'FAILED',
      'HTTP 400 OAuthException 190'
    );
    expect(JSON.stringify(warnings)).toContain('HTTP 400');
    expect(JSON.stringify(warnings)).not.toContain('test-token');
  });

  it('marks a network failure FAILED by its name', async () => {
    fetchMock.mockRejectedValue(
      Object.assign(new Error('slow'), { name: 'TimeoutError' })
    );

    await expect(service.sendSubscribeCapi(INPUT)).resolves.toBe('FAILED');

    expect(markCapi).toHaveBeenCalledWith(
      INPUT.eventId,
      'FAILED',
      'TimeoutError'
    );
  });

  it('does not throw when the outcome cannot be recorded', async () => {
    markCapi.mockRejectedValue(
      Object.assign(new Error('gone'), { code: '08006' })
    );

    await expect(service.sendSubscribeCapi(INPUT)).resolves.toBe('SENT');

    expect(JSON.stringify(warnings)).toContain('08006');
  });
});
