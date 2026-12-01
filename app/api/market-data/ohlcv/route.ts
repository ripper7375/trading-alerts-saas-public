/**
 * Market Data OHLCV API — candlesticks for /terminal and /free
 *
 * GET /api/market-data/ohlcv?symbol=XAUUSD&timeframe=M5&limit=300
 *
 * Bars from market_data_v6 (Unix UTC seconds, bar open time), oldest first.
 * Any signed-in user, FREE or PRO: there is no tier gate. The monolith reads
 * the table itself; it does not forward to operation-service.
 *
 * M5 and M15 are the stored, closed bars. H1 and H4 are not stored: they are
 * built here from the stored M15 bars (lib/charts/ohlcv-aggregation), so the
 * newest one may still be forming.
 *
 * `symbol` and `timeframe` are case-insensitive and allow-listed (400
 * otherwise). `limit` never rejects: see `parseOhlcvQuery`.
 *
 * @module app/api/market-data/ohlcv/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import {
  SOURCE_TIMEFRAME,
  deriveOhlcvBars,
  isDerivedTimeframe,
  sourceRowsNeeded,
} from '@/lib/charts/ohlcv-aggregation';
import {
  parseOhlcvQuery,
  toOhlcvBars,
  type OhlcvBar,
} from '@/lib/charts/ohlcv-validation';
import { marketPrisma } from '@/lib/db/market-prisma';

interface OhlcvResponse {
  success: boolean;
  symbol?: string;
  timeframe?: string;
  ohlcv?: OhlcvBar[];
  metadata?: {
    /** Open time of the newest bar returned, or null when there is none. */
    timestamp: number | null;
    /** Bars in `ohlcv`. */
    bars: number;
    /** The limit applied to the query. */
    bars_requested: number;
    /**
     * Rows the database answered, before unusable ones were dropped. For H1 and
     * H4 these are M15 rows.
     */
    bars_received: number;
    source: 'database';
  };
  error?: string;
}

/** An authenticated answer must never be stored by a shared cache. */
function respond(
  body: OhlcvResponse,
  status: number
): NextResponse<OhlcvResponse> {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function GET(
  request: NextRequest
): Promise<NextResponse<OhlcvResponse>> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return respond({ success: false, error: 'Unauthorized' }, 401);
    }

    const query = parseOhlcvQuery(new URL(request.url).searchParams);
    if (!query.ok) {
      return respond({ success: false, error: query.error }, 400);
    }
    const { symbol, timeframe, limit } = query;
    // H1 and H4 are not stored: read the M15 rows their bars are built from.
    const derived = isDerivedTimeframe(timeframe) ? timeframe : null;

    // Name the columns. A read with no `select` asks for every column of the
    // generated client, so one column added to the schema before its migration
    // is applied would fail this route
    // (.claude/architecture/database-traps.md, the `User.deletedAt` outage).
    const rows = await marketPrisma.marketDataV6.findMany({
      where: { symbol, timeframe: derived ? SOURCE_TIMEFRAME : timeframe },
      orderBy: { timestamp: 'desc' },
      take: derived ? sourceRowsNeeded(derived, limit) : limit,
      select: {
        timestamp: true,
        open: true,
        high: true,
        low: true,
        close: true,
        volume: true,
      },
    });
    const stored = toOhlcvBars(rows);
    const ohlcv = derived ? deriveOhlcvBars(stored, derived, limit) : stored;

    return respond(
      {
        success: true,
        symbol,
        timeframe,
        ohlcv,
        metadata: {
          timestamp: ohlcv[ohlcv.length - 1]?.time ?? null,
          bars: ohlcv.length,
          bars_requested: limit,
          bars_received: rows.length,
          source: 'database',
        },
      },
      200
    );
  } catch (error) {
    console.error('GET /api/market-data/ohlcv error:', error);
    return respond(
      { success: false, error: 'Failed to fetch OHLCV data' },
      500
    );
  }
}
