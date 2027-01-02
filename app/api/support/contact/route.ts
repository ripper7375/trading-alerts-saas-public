/**
 * Support Contact API Route
 *
 * POST /api/support/contact
 * A signed-in trader's message to support. It is mailed to the support inbox
 * (support@davintrade.app) with the trader's own account address as the
 * reply-to, so it works on devices with no mail app (a `mailto:` link opens
 * nothing there).
 *
 * Signed in only, and rate limited per account, so it cannot be used to send
 * mail to anyone else or to flood the inbox. The text is escaped before it goes
 * into the HTML of the mail.
 *
 * @module app/api/support/contact/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { sendEmail } from '@/lib/email/email';
import { escapeHtml } from '@/lib/email/i18n/catalog';
import { logger } from '@/lib/logger';
import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';
import { reportRateRefusal } from '@/lib/security/user-ban/rate-refusal';

export const dynamic = 'force-dynamic';

/** Where a trader's message arrives. */
const SUPPORT_INBOX = 'support@davintrade.app';

const MAX_CATEGORY_LENGTH = 80;
const MAX_MESSAGE_LENGTH = 4000;

/** 5 messages per hour per account. */
const SUPPORT_CONTACT_RATE_LIMIT: RateLimitConfig = {
  limit: 5,
  windowSeconds: 3600,
  prefix: 'ratelimit:support-contact',
};

/** One line of plain text: no line breaks or control characters (they would split a mail header). */
function oneLine(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, MAX_CATEGORY_LENGTH);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await getServerSession(authOptions);
  const user = session?.user;
  if (!user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!user.email) {
    return NextResponse.json(
      { error: 'Your account has no e-mail address to answer to' },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const { category, message } = (body ?? {}) as {
    category?: unknown;
    message?: unknown;
  };
  if (typeof category !== 'string' || typeof message !== 'string') {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
  const topic = oneLine(category);
  const text = message.trim();
  if (!topic || !text || text.length > MAX_MESSAGE_LENGTH) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  // A rate limiter that cannot be reached must not stop a trader from reaching support.
  try {
    const limit = await checkRateLimit(user.id, SUPPORT_CONTACT_RATE_LIMIT);
    if (!limit.success) {
      await reportRateRefusal(user.id);
      return NextResponse.json(
        { error: 'Too many messages. Please try again later.' },
        { status: 429 }
      );
    }
  } catch {
    logger.warn('Support contact rate limiter unavailable');
  }

  const rows: Array<[string, string]> = [
    ['From', user.email],
    ['Name', user.name ?? ''],
    ['Account', user.id],
    ['Tier', String(user.tier ?? '')],
    ['Category', topic],
  ];
  const html =
    `<table cellpadding="4" style="font-family:sans-serif;font-size:14px">` +
    rows
      .map(
        ([label, value]) =>
          `<tr><td><strong>${label}</strong></td><td>${escapeHtml(value)}</td></tr>`
      )
      .join('') +
    `</table>` +
    `<p style="font-family:sans-serif;font-size:14px;white-space:pre-wrap">${escapeHtml(text)}</p>`;

  const sent = await sendEmail(
    SUPPORT_INBOX,
    `[Support] ${topic} - ${oneLine(user.email)}`,
    html,
    { replyTo: user.email }
  );
  if (!sent.success) {
    logger.warn('Support contact message was not accepted');
    return NextResponse.json({ error: 'Could not send' }, { status: 503 });
  }
  return NextResponse.json({ success: true });
}
