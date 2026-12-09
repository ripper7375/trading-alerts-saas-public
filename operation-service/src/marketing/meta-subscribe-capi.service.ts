/**
 * Sends one `Subscribe` to the Meta Conversions API (order TA-T5, plan §6.3).
 *
 * Callers check consent first: `record_subscribe_v1` answers `capiDue` only for
 * a stored, consented session. The e-mail is normalised and hashed here, at
 * send time, and stored nowhere.
 *
 * Never throws, and there is no retry queue: a failed send is recorded as
 * FAILED, and only a redelivery of the same invoice would send it again.
 *
 * @module marketing/meta-subscribe-capi.service
 */
import { Injectable, Logger } from '@nestjs/common';

import { CapiStatus, MarketingDbService } from './marketing-db.service';
import { describeDbError, sha256Hex } from './marketing.util';

export const GRAPH_API_VERSION = 'v26.0';

/**
 * As order TA-T5 sets it. Meta documents `client_user_agent` as required for
 * `website` events and a billing event has none, so confirm delivery in Meta's
 * Test Events before relying on it (TA-T5 report, finding F-1).
 */
const ACTION_SOURCE = 'website';

const SEND_TIMEOUT_MS = 5_000;

export interface SubscribeCapiInput {
  eventId: string;
  externalIdHash: string;
  /** Raw address; only its hash leaves this file. */
  email: string;
  amountPaid: number;
  currency: string;
  sourceDomain?: string;
  countryCode?: string | null;
  fbp?: string | null;
  fbc?: string | null;
}

export type SubscribeCapiOutcome = CapiStatus | 'NOT_CONFIGURED';

interface MetaSettings {
  pixelId: string;
  accessToken: string;
}

function settings(): MetaSettings | null {
  const pixelId =
    process.env['META_PIXEL_ID']?.trim() ||
    process.env['NEXT_PUBLIC_META_PIXEL_ID']?.trim();
  const accessToken = process.env['META_CAPI_ACCESS_TOKEN']?.trim();
  return pixelId && accessToken ? { pixelId, accessToken } : null;
}

function buildEvent(input: SubscribeCapiInput): Record<string, unknown> {
  return {
    event_name: 'Subscribe',
    event_time: Math.floor(Date.now() / 1000),
    event_id: input.eventId,
    action_source: ACTION_SOURCE,
    event_source_url: `https://${input.sourceDomain ?? 'davintrade.app'}/pricing`,
    user_data: {
      external_id: [input.externalIdHash],
      em: [sha256Hex(input.email.trim().toLowerCase())],
      ...(input.countryCode && {
        country: [sha256Hex(input.countryCode.toLowerCase())],
      }),
      ...(input.fbp && { fbp: input.fbp }),
      ...(input.fbc && { fbc: input.fbc }),
    },
    custom_data: { value: input.amountPaid, currency: input.currency },
  };
}

/** `null` when Meta accepted the event, else a short reason with no token and no Meta message. */
async function post(
  event: Record<string, unknown>,
  { pixelId, accessToken }: MetaSettings
): Promise<string | null> {
  const testCode = process.env['META_TEST_EVENT_CODE']?.trim();
  try {
    const response = await fetch(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${encodeURIComponent(pixelId)}/events`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // the token goes in the body: URLs are logged, bodies are not
        body: JSON.stringify({
          data: [event],
          ...(testCode && { test_event_code: testCode }),
          access_token: accessToken,
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      }
    );
    if (response.ok) return null;
    const body = (await response.json().catch(() => null)) as {
      error?: { type?: string; code?: number };
    } | null;
    return [`HTTP ${response.status}`, body?.error?.type, body?.error?.code]
      .filter(Boolean)
      .join(' ');
  } catch (error) {
    return error instanceof Error ? error.name : 'send failed';
  }
}

@Injectable()
export class MetaSubscribeCapiService {
  private readonly logger = new Logger(MetaSubscribeCapiService.name);

  constructor(private readonly marketingDb: MarketingDbService) {}

  /** Unconfigured: nothing is sent and nothing is marked. */
  async sendSubscribeCapi(
    input: SubscribeCapiInput
  ): Promise<SubscribeCapiOutcome> {
    const meta = settings();
    if (!meta) return 'NOT_CONFIGURED';

    const failure = await post(buildEvent(input), meta);
    const status: CapiStatus = failure === null ? 'SENT' : 'FAILED';
    if (failure !== null) {
      this.logger.warn(`Subscribe not accepted by Meta: ${failure}`);
    }
    try {
      await this.marketingDb.markCapi(input.eventId, status, failure);
    } catch (error) {
      this.logger.warn(
        `could not record the outcome: ${describeDbError(error)}`
      );
    }
    return status;
  }
}
