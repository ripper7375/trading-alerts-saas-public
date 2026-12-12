/**
 * Admin API for the private monthly offer.
 *
 * GET    the flag, the offer price and the history of sends.
 * POST   `{ action: 'preview' | 'send', segment, emails?, expectedCount?, validDays? }`.
 *        `preview` is read-only and returns who would get the offer; `send` must echo the
 *        previewed count and is refused when the live count differs.
 * PATCH  `{ priceUsd, reason? }` sets SystemConfig `private_monthly_offer_price`. A price that is
 *        already out on an offer is not changed; only offers sent afterwards use the new one.
 *
 * Admin only. Never public: the offer and its price do not appear on any public route.
 *
 * @module app/api/admin/private-offers/route
 */

import { NextRequest, NextResponse } from 'next/server';

import { AuthError } from '@/lib/auth/errors';
import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { getOfferPriceUsd } from '@/lib/offers/offer-config';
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
    const adminId = session.user?.id ?? 'unknown';
    const adminEmail = session.user?.email ?? 'unknown';

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    const priceUsd = Number(body?.['priceUsd']);
    if (!(priceUsd > 0) || priceUsd > MAX_PRICE_USD) {
      return NextResponse.json(
        { error: `Price must be above 0 and at most ${MAX_PRICE_USD}` },
        { status: 400 }
      );
    }
    const rounded = Math.round(priceUsd * 100) / 100;
    const reason =
      typeof body?.['reason'] === 'string'
        ? (body['reason'] as string).slice(0, 500)
        : undefined;

    const oldValue = String(await getOfferPriceUsd());
    const newValue = String(rounded);
    if (oldValue === newValue) {
      return NextResponse.json({ success: true, priceUsd: rounded });
    }

    await prisma.systemConfig.upsert({
      where: { key: OFFER_PRICE_KEY },
      create: {
        key: OFFER_PRICE_KEY,
        value: newValue,
        valueType: 'number',
        category: 'offers',
        description:
          'Private one-month PRO offer price in USD (never shown publicly)',
        updatedBy: adminId,
      },
      update: { value: newValue, updatedBy: adminId },
    });
    await prisma.systemConfigHistory.create({
      data: {
        configKey: OFFER_PRICE_KEY,
        oldValue,
        newValue,
        changedBy: adminEmail,
        reason,
      },
    });
    return NextResponse.json({ success: true, priceUsd: rounded });
  } catch (error) {
    return failure(error, 'Failed to update the offer price');
  }
}
