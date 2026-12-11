import { Logger } from '@nestjs/common';
import { Pool } from 'pg';

import { MarketingDbService } from './marketing-db.service';

jest.mock('pg', () => ({ Pool: jest.fn() }));

const MockPool = Pool as unknown as jest.Mock;

const URL = 'postgresql://db.example.test/marketing';
const HASH = 'a'.repeat(64);

describe('MarketingDbService', () => {
  const original = process.env['MARKETING_DB_INGEST_URL'];
  let query: jest.Mock;
  let end: jest.Mock;
  let on: jest.Mock;
  let warnings: unknown[][];
  let service: MarketingDbService;

  beforeEach(() => {
    query = jest.fn().mockResolvedValue({ rows: [] });
    end = jest.fn().mockResolvedValue(undefined);
    on = jest.fn();
    MockPool.mockReset();
    MockPool.mockImplementation(() => ({ query, end, on }));
    warnings = [];
    jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation((...args: unknown[]) => {
        warnings.push(args);
      });
    process.env['MARKETING_DB_INGEST_URL'] = `  ${URL}  `;
    service = new MarketingDbService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (original === undefined) delete process.env['MARKETING_DB_INGEST_URL'];
    else process.env['MARKETING_DB_INGEST_URL'] = original;
  });

  describe('without MARKETING_DB_INGEST_URL', () => {
    it.each([undefined, '', '   '])(
      'does nothing and opens no connection (%p)',
      async (value) => {
        if (value === undefined) {
          delete process.env['MARKETING_DB_INGEST_URL'];
        } else {
          process.env['MARKETING_DB_INGEST_URL'] = value;
        }

        await expect(
          service.recordSubscribe({
            externalIdHash: HASH,
            eventId: 'Subscribe:x',
            valueUsd: 29,
            currency: 'USD',
          })
        ).resolves.toBeNull();
        await expect(service.markCapi('e', 'SENT', null)).resolves.toBe(false);
        await expect(service.forgetExternalId(HASH)).resolves.toBeNull();
        await service.onApplicationShutdown();

        expect(MockPool).not.toHaveBeenCalled();
      }
    );
  });

  it('opens one small pool with timeouts, from the trimmed URL', async () => {
    await service.markCapi('e', 'SENT', null);
    await service.markCapi('f', 'SENT', null);

    expect(MockPool).toHaveBeenCalledTimes(1);
    expect(MockPool).toHaveBeenCalledWith({
      connectionString: URL,
      max: 3,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      query_timeout: 5_000,
    });
  });

  it('records a subscribe through the contract function, parameterised', async () => {
    const result = { eventCreated: true, capiDue: true };
    query.mockResolvedValue({ rows: [{ result }] });
    const input = {
      externalIdHash: HASH,
      eventId: 'Subscribe:x',
      valueUsd: 29,
      currency: 'USD',
    };

    await expect(service.recordSubscribe(input)).resolves.toEqual(result);

    expect(query.mock.calls).toEqual([
      [
        'SELECT marketing.record_subscribe_v1($1::jsonb) AS result',
        [JSON.stringify(input)],
      ],
    ]);
  });

  it('marks a send through mark_capi_v1', async () => {
    query.mockResolvedValue({ rows: [{ updated: true }] });

    await expect(
      service.markCapi('Subscribe:x', 'FAILED', 'HTTP 500')
    ).resolves.toBe(true);

    expect(query.mock.calls).toEqual([
      [
        'SELECT marketing.mark_capi_v1($1, $2, $3) AS updated',
        ['Subscribe:x', 'FAILED', 'HTTP 500'],
      ],
    ]);
  });

  it('forgets an identity in two passes and reports the rows of both', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ deleted: 3 }] })
      .mockResolvedValueOnce({ rows: [{ deleted: 1 }] });

    await expect(service.forgetExternalId(HASH)).resolves.toBe(4);

    const call = [
      'SELECT marketing.forget_external_id_v1($1) AS deleted',
      [HASH],
    ];
    expect(query.mock.calls).toEqual([call, call]);
  });

  it('fails the forget when its second pass fails', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ deleted: 3 }] })
      .mockRejectedValueOnce(Object.assign(new Error('x'), { code: '08006' }));

    await expect(service.forgetExternalId(HASH)).rejects.toThrow('08006');
  });

  it('never lets a driver message out: it can name the host', async () => {
    query.mockRejectedValue(
      Object.assign(new Error('getaddrinfo ENOTFOUND db.example.test'), {
        code: 'ENOTFOUND',
      })
    );

    const error = await service.forgetExternalId(HASH).catch((e: unknown) => e);

    expect(error).toMatchObject({
      message: 'marketing database error: ENOTFOUND',
      code: 'ENOTFOUND',
    });
    expect(JSON.stringify(error)).not.toContain('db.example.test');
  });

  it('survives a dropped idle connection and logs its code only', async () => {
    await service.markCapi('e', 'SENT', null);
    const [event, handler] = on.mock.calls[0] as [
      string,
      (error: unknown) => void,
    ];

    handler(
      Object.assign(new Error('terminated by db.example.test'), {
        code: '57P01',
      })
    );

    expect(event).toBe('error');
    expect(JSON.stringify(warnings)).toContain('57P01');
    expect(JSON.stringify(warnings)).not.toContain('db.example.test');
  });

  it('closes the pool once on shutdown, and a failed close does not throw', async () => {
    await service.markCapi('e', 'SENT', null);
    end.mockRejectedValue(new Error('already closing'));

    await service.onApplicationShutdown();
    await service.onApplicationShutdown();

    expect(end).toHaveBeenCalledTimes(1);
  });
});
