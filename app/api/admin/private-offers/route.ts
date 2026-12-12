/**
 * Admin API for the private monthly offer.
 *
 * GET    the flag, the settings (price, send mode, automatic validity, next automatic run) and
 *        the history of sends.
 * POST   `{ action: 'preview' | 'send', segment, emails?, expectedCount?, validDays? }`.
 *        `preview` is read-only and returns who would get the offer; `send` must echo the
 *        previewed count and is refused when the live count differs. While the send mode is
 *        AUTO the by-hand send to the "cancelled the trial" segment is refused (409
 *        AUTO_MODE): one way or the other, not both. Named accounts can still be sent to.
 * PATCH  `{ priceUsd?, mode?, autoValidDays?, reason? }` sets SystemConfig
 *        `private_monthly_offer_price`, `private_offer_send_mode` (MANUAL | AUTO) and
 *        `private_offer_auto_valid_days`. A price that is already out on an offer is not
 *        changed; only offers sent afterwards use the new one.
 *
 * Admin only. Never public: the offer and its price do not appear on any public route.
 *
 * @module app/api/admin/private-offers/route
 */

import { NextRequest, NextResponse } from 'next/server';

import { AuthError } from '@/lib/auth/errors';
import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { AUTO_SEND_DAYS, nextAutoRun } from '@/lib/offers/auto-schedule';
import {
  getAutoValidDays,
  getOfferPriceUsd,
  getOfferSendMode,
  MAX_AUTO_VALID_DAYS,
  MIN_AUTO_VALID_DAYS,
  OFFER_AUTO_DAYS_KEY,
  OFFER_MODE_KEY,
  saveOfferSetting,
} from '@/lib/offers/offer-config';
import { isPrivateOfferEnabled } from '@/lib/offers/offer-flag';
import {
  DEFAULT_OFFER_VALID_DAYS,
  MAX_OFFER_VALID_DAYS,
  MIN_OFFER_VALID_DAYS,
  OFFER_PRICE_KEY,
  type OfferSegment,
} from '@/lib/offers/offer-rules';
import {
  dispatchOffers,
  findRecipients,
  listBatches,
  MAX_RECIPIENTS_PER_SEND,
  OfferCountMismatchError,
} from '@/lib/offers/dispatch';

const MAX_EMAILS = 200;
const MAX_PRICE_USD = 1000;

function failure(error: unknown, what: string): NextResponse {
  if (error instanceof AuthError) {
    return NextResponse.json(
      { error: error.message },
      { status: error.statusCode }
    );
  }
  console.error(`[Admin Offers] ${what}:`, error);
  return NextResponse.json({ error: what }, { status: 500 });
}

function parseSegment(value: unknown): OfferSegment | null {
  return value === 'TRIAL_CANCELLED' || value === 'EMAILS' ? value : null;
}

function parseEmails(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_EMAILS) return null;
  return value.every(
    (email) => typeof email === 'string' && email.length <= 320
  )
    ? (value as string[])
    : null;
}

/** `a***@example.com`: enough for the admin to recognise a recipient, not to copy it. */
function maskEmail(email: string | null): string {
  if (!email) return '(no e-mail)';
  const [name = '', domain = ''] = email.split('@');
  return `${name.slice(0, 1)}***@${domain}`;
}

export async function GET(): Promise<NextResponse> {
  try {
    await requireAdmin();
    return NextResponse.json({
      enabled: isPrivateOfferEnabled(),
      priceUsd: await getOfferPriceUsd(),
      mode: await getOfferSendMode(),
      auto: {
        days: AUTO_SEND_DAYS,
        validDays: await getAutoValidDays(),
        minValidDays: MIN_AUTO_VALID_DAYS,
        maxValidDays: MAX_AUTO_VALID_DAYS,
        nextRun: nextAutoRun(new Date()).toISOString(),
      },
      validDays: {
        default: DEFAULT_OFFER_VALID_DAYS,
        min: MIN_OFFER_VALID_DAYS,
        max: MAX_OFFER_VALID_DAYS,
      },
      maxRecipients: MAX_RECIPIENTS_PER_SEND,
      batches: await listBatches(),
    });
  } catch (error) {
    return failure(error, 'Failed to load private offers');
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireAdmin();
    if (!isPrivateOfferEnabled()) {
      return NextResponse.json(
        { error: 'Private offers are switched off (PRIVATE_OFFER_ENABLED)' },
        { status: 503 }
      );
    }

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const segment = parseSegment(body?.['segment']);
    const emails = parseEmails(body?.['emails']);
    if (!body || !segment || emails === null) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    if (segment === 'EMAILS' && emails.length === 0) {
      return NextResponse.json(
        { error: 'List at least one e-mail address' },
        { status: 400 }
      );
    }

    if (body['action'] === 'preview') {
      const userIds = await findRecipients({ segment, emails });
      const users = await prisma.user.findMany({
        where: { id: { in: userIds.slice(0, 20) } },
        select: { email: true },
      });
      return NextResponse.json({
        count: userIds.length,
        sample: users.map((user) => maskEmail(user.email)),
      });
    }

    if (body['action'] === 'send') {
      if (
        segment === 'TRIAL_CANCELLED' &&
        (await getOfferSendMode()) === 'AUTO'
      ) {
        return NextResponse.json(
          {
            error:
              'Automatic sending is on, so this send is done by the schedule. Switch to manual to send by hand.',
            code: 'AUTO_MODE',
          },
          { status: 409 }
        );
      }
      const expectedCount = Number(body['expectedCount']);
      if (!Number.isInteger(expectedCount) || expectedCount < 1) {
        return NextResponse.json(
          { error: 'Preview first, then confirm the count' },
          { status: 400 }
        );
      }
      try {
        const result = await dispatchOffers({
          adminId: session.user?.id ?? 'unknown',
          segment,
          emails,
          expectedCount,
          validDays: Number(body['validDays']),
        });
        return NextResponse.json({
          success: true,
          batchId: result.batchId,
          sent: result.sent,
          priceUsd: result.priceUsd,
          expiresAt: result.expiresAt.toISOString(),
        });
      } catch (error) {
        if (error instanceof OfferCountMismatchError) {
          return NextResponse.json(
            {
              error:
                'The number of eligible users changed. Preview again before sending.',
              expected: error.expected,
              actual: error.actual,
            },
            { status: 409 }
          );
        }
        throw error;
      }
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (error) {
    return failure(error, 'Failed to process private offers');
  }
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireAdmin();
    const admin = {
      id: session.user?.id ?? 'unknown',
      email: session.user?.email ?? 'unknown',
    };

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const reason =
      typeof body?.['reason'] === 'string'
        ? (body['reason'] as string).slice(0, 500)
        : undefined;

    const wantsPrice = body?.['priceUsd'] !== undefined;
    const wantsMode = body?.['mode'] !== undefined;
    const wantsDays = body?.['autoValidDays'] !== undefined;
    if (!wantsPrice && !wantsMode && !wantsDays) {
      return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
    }

    const priceUsd = Number(body?.['priceUsd']);
    if (wantsPrice && (!(priceUsd > 0) || priceUsd > MAX_PRICE_USD)) {
      return NextResponse.json(
        { error: `Price must be above 0 and at most ${MAX_PRICE_USD}` },
        { status: 400 }
      );
    }
    const mode = body?.['mode'];
    if (wantsMode && mode !== 'MANUAL' && mode !== 'AUTO') {
      return NextResponse.json(
        { error: 'Mode must be MANUAL or AUTO' },
        { status: 400 }
      );
    }
    const days = Number(body?.['autoValidDays']);
    if (
      wantsDays &&
      (!Number.isInteger(days) ||
        days < MIN_AUTO_VALID_DAYS ||
        days > MAX_AUTO_VALID_DAYS)
    ) {
      return NextResponse.json(
        {
          error: `Valid days must be a whole number from ${MIN_AUTO_VALID_DAYS} to ${MAX_AUTO_VALID_DAYS}`,
        },
        { status: 400 }
      );
    }

    if (wantsPrice) {
      const rounded = Math.round(priceUsd * 100) / 100;
      await saveOfferSetting(
        OFFER_PRICE_KEY,
        String(await getOfferPriceUsd()),
        String(rounded),
        {
          valueType: 'number',
          description:
            'Private one-month PRO offer price in USD (never shown publicly)',
        },
        admin,
        reason
      );
    }
    if (wantsMode) {
      await saveOfferSetting(
        OFFER_MODE_KEY,
        await getOfferSendMode(),
        mode as string,
        {
          valueType: 'string',
          description:
            'How the private offer is sent: MANUAL (an admin sends) or AUTO (2nd and 17th)',
        },
        admin,
        reason
      );
    }
    if (wantsDays) {
      await saveOfferSetting(
        OFFER_AUTO_DAYS_KEY,
        String(await getAutoValidDays()),
        String(days),
        {
          valueType: 'number',
          description: 'Days an automatically sent private offer stays open',
        },
        admin,
        reason
      );
    }

    return NextResponse.json({
      success: true,
      priceUsd: await getOfferPriceUsd(),
      mode: await getOfferSendMode(),
      autoValidDays: await getAutoValidDays(),
    });
  } catch (error) {
    return failure(error, 'Failed to update the offer settings');
  }
}
