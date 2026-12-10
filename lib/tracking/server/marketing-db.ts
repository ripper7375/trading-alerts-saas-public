/**
 * The `<MARKETING_DB>` client of davintrade.app (order TA-T3, plan §6.6).
 *
 * It connects as `app_ingest`, which may only EXECUTE the functions of the ingestion contract, so
 * this module calls those and never reads or writes a table. Without `MARKETING_DB_INGEST_URL` every
 * call does nothing. Errors reach the caller; log only their code (a driver message can name the
 * host).
 */
import 'server-only';

import { Pool } from 'pg';

export interface RecordEventResult {
  eventCreated: boolean;
  capiDue: boolean;
  highIntentCrossed: boolean;
  highIntentEventId?: string;
}

export type CapiStatus = 'SENT' | 'FAILED' | 'SKIPPED_NO_CONSENT';

const globalForMarketing = globalThis as unknown as {
  marketingIngestPool: Pool | undefined;
};

function connectionString(): string | undefined {
  return process.env['MARKETING_DB_INGEST_URL']?.trim() || undefined;
}

export function isMarketingDbConfigured(): boolean {
  return connectionString() !== undefined;
}

function getPool(): Pool | null {
  const url = connectionString();
  if (!url) return null;
  if (!globalForMarketing.marketingIngestPool) {
    // TLS comes from the URL (`sslmode=verify-full`); nothing here relaxes it
    const pool = new Pool({
      connectionString: url,
      max: 3,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      query_timeout: 5_000,
    });
    // an idle connection that drops must not take the process down
    pool.on('error', (error) => {
      console.warn('[marketing-db] idle connection:', describeDbError(error));
    });
    globalForMarketing.marketingIngestPool = pool;
  }
  return globalForMarketing.marketingIngestPool;
}

/** An error as it may be logged: its code, never its message. */
export function describeDbError(error: unknown): string {
  const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
  return String(code ?? name ?? 'unknown error');
}

/** SQLSTATE 22023: the function refused the payload. */
export function isInvalidPayloadError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === '22023';
}

/** `false` when no database is configured. */
export async function recordConsent(
  payload: Record<string, unknown>
): Promise<boolean> {
  const pool = getPool();
  if (!pool) return false;
  await pool.query('SELECT marketing.record_consent_v1($1::jsonb)', [
    JSON.stringify(payload),
  ]);
  return true;
}

/** `null` when no database is configured. */
export async function recordEvent(
  payload: Record<string, unknown>
): Promise<RecordEventResult | null> {
  const pool = getPool();
  if (!pool) return null;
  const { rows } = await pool.query(
    'SELECT marketing.record_event_v1($1::jsonb) AS result',
    [JSON.stringify(payload)]
  );
  return (rows[0]?.result as RecordEventResult | undefined) ?? null;
}

/** `false` when no database is configured or no event has that id. */
export async function markCapi(
  eventId: string,
  status: CapiStatus,
  error: string | null
): Promise<boolean> {
  const pool = getPool();
  if (!pool) return false;
  const { rows } = await pool.query(
    'SELECT marketing.mark_capi_v1($1, $2, $3) AS updated',
    [eventId, status, error]
  );
  return rows[0]?.updated === true;
}
