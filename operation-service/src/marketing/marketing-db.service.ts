/**
 * The `<MARKETING_DB>` client of operation-service (order TA-T5, plan §6.6).
 *
 * It connects as `app_ingest`, which may only EXECUTE the functions of the
 * ingestion contract, so this service calls those and never reads or writes a
 * table. Without `MARKETING_DB_INGEST_URL` every call does nothing.
 *
 * Errors reach the caller as `marketing database error: <code>`. The driver's
 * own message never leaves this file, because callers log what they catch.
 *
 * @module marketing/marketing-db.service
 */
import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Pool } from 'pg';

import { describeDbError } from './marketing.util';

export interface RecordSubscribeInput {
  externalIdHash: string;
  eventId: string;
  valueUsd: number;
  currency: string;
}

export interface RecordSubscribeResult {
  eventCreated: boolean;
  capiDue: boolean;
  sourceDomain?: string;
  countryCode?: string | null;
  fbp?: string | null;
  fbc?: string | null;
}

export type CapiStatus = 'SENT' | 'FAILED';

export class MarketingDbError extends Error {
  constructor(readonly code: string) {
    super(`marketing database error: ${code}`);
    this.name = 'MarketingDbError';
  }
}

const FORGET_SQL = 'SELECT marketing.forget_external_id_v1($1) AS deleted';

@Injectable()
export class MarketingDbService implements OnApplicationShutdown {
  private readonly logger = new Logger(MarketingDbService.name);
  private pool: Pool | null = null;

  /** `null` when no database is configured. */
  async recordSubscribe(
    input: RecordSubscribeInput
  ): Promise<RecordSubscribeResult | null> {
    const rows = await this.query(
      'SELECT marketing.record_subscribe_v1($1::jsonb) AS result',
      [JSON.stringify(input)]
    );
    return (rows?.[0]?.['result'] as RecordSubscribeResult | undefined) ?? null;
  }

  /** `false` when no database is configured or no event has that id. */
  async markCapi(
    eventId: string,
    status: CapiStatus,
    error: string | null
  ): Promise<boolean> {
    const rows = await this.query(
      'SELECT marketing.mark_capi_v1($1, $2, $3) AS updated',
      [eventId, status, error]
    );
    return rows?.[0]?.['updated'] === true;
  }

  /**
   * Account deletion. Returns the number of rows that carried the identity, or
   * `null` when no database is configured.
   *
   * Two passes: the function clears events before sessions, so one pass can
   * miss a `Subscribe` that commits while it waits for the session row.
   */
  async forgetExternalId(externalIdHash: string): Promise<number | null> {
    const first = await this.query(FORGET_SQL, [externalIdHash]);
    if (!first) return null;
    const second = await this.query(FORGET_SQL, [externalIdHash]);
    return (
      Number(first[0]?.['deleted'] ?? 0) + Number(second?.[0]?.['deleted'] ?? 0)
    );
  }

  async onApplicationShutdown(): Promise<void> {
    const pool = this.pool;
    this.pool = null;
    await pool?.end().catch((error: unknown) => {
      this.logger.warn(`pool did not close: ${describeDbError(error)}`);
    });
  }

  private async query(
    sql: string,
    values: unknown[]
  ): Promise<Record<string, unknown>[] | null> {
    try {
      const pool = this.getPool();
      if (!pool) return null;
      const { rows } = await pool.query(sql, values);
      return rows as Record<string, unknown>[];
    } catch (error) {
      throw new MarketingDbError(describeDbError(error));
    }
  }

  private getPool(): Pool | null {
    if (this.pool) return this.pool;
    const connectionString = process.env['MARKETING_DB_INGEST_URL']?.trim();
    if (!connectionString) return null;
    // TLS comes from the URL (`sslmode=verify-full`); nothing here relaxes it
    const pool = new Pool({
      connectionString,
      max: 3,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      query_timeout: 5_000,
    });
    // an idle connection that drops must not take the process down
    pool.on('error', (error) => {
      this.logger.warn(`idle connection: ${describeDbError(error)}`);
    });
    this.pool = pool;
    return pool;
  }
}
