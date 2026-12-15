/**
 * Which language and formats an e-mail to one person is written in.
 *
 * Order, field by field: what the person saved in Settings -> Language &
 * Region (`UserPreferences.preferences`), then the cookies and the IP-derived
 * timezone of the request that triggered the mail, then English and UTC. The
 * saved choice comes first on purpose: a sign-in alert or a password reset is
 * sent to the account owner, and the browser that triggered it may be someone
 * else's.
 *
 * The exception is the signed-in owner acting on their own account (2FA, a
 * password change, a plan change ...): the caller passes `preferRequest` and the
 * language they are using right now comes first (Language Matching).
 *
 * Never throws: an e-mail is worth sending in English rather than not at all.
 *
 * @module lib/email/recipient-locale
 */

import 'server-only';

import { cookies, headers } from 'next/headers';

import type { Prisma } from '@prisma/client';

import { prisma } from '@/lib/db/prisma';
import { isSupportedCurrency } from '@/lib/country-config';
import {
  CURRENCY_COOKIE,
  IP_TIMEZONE_HEADERS,
} from '@/lib/i18n/locale-resolver';

import {
  EMAIL_HINT_COOKIES,
  normalizeEmailDateFormat,
  normalizeEmailLanguage,
  normalizeEmailTimeFormat,
  normalizeEmailTimezone,
  resolveEmailLocale,
  type EmailLocale,
  type EmailLocaleHint,
} from './i18n';

/**
 * How a sender looks a recipient's locale up. `preferRequest` is for mail the
 * signed-in owner triggers on their own account: their current UI language
 * comes before what the account saved earlier.
 */
export interface EmailLocaleOptions {
  preferRequest?: boolean;
}

/** An explicit locale for the mail, or how to look the recipient's up. */
export type EmailLocaleChoice = EmailLocale | EmailLocaleOptions;

function formatsHint(value: string | undefined): EmailLocaleHint {
  const [dateFormat, timeFormat] = (value ?? '').split('.');
  return { dateFormat, timeFormat };
}

/** The locale cookies and IP timezone of the request in flight, if any. */
export async function requestEmailLocaleHint(): Promise<EmailLocaleHint> {
  try {
    const jar = await cookies();
    const requestHeaders = await headers();
    const detectedTimezone = IP_TIMEZONE_HEADERS.map((name) =>
      requestHeaders.get(name)
    ).find((value) => !!value);

    return {
      language: jar.get(EMAIL_HINT_COOKIES.language)?.value,
      timezone: jar.get(EMAIL_HINT_COOKIES.timezone)?.value ?? detectedTimezone,
      ...formatsHint(jar.get(EMAIL_HINT_COOKIES.formats)?.value),
    };
  } catch {
    // Not inside a request (a webhook retry, a cron, a test).
    return {};
  }
}

/** What the account with this address saved in Settings, if anything. */
export async function savedEmailLocaleHint(
  email: string
): Promise<EmailLocaleHint> {
  try {
    const row = await prisma.userPreferences.findFirst({
      where: { user: { email } },
      select: { preferences: true },
    });
    const stored = (row?.preferences ?? {}) as Record<string, unknown>;
    return {
      language: stored['language'],
      timezone: stored['timezone'],
      dateFormat: stored['dateFormat'],
      timeFormat: stored['timeFormat'],
    };
  } catch (error) {
    console.error('[Email] Could not read saved language preferences:', error);
    return {};
  }
}

/**
 * The locale an e-mail to `email` is written in.
 *
 * Default: the saved choice first. That is what an unauthenticated route
 * (forgot-password, resend-verification, verify-email) needs: the request there
 * may be a third party's, and must not push the owner's mail into another
 * language. With `preferRequest` (only for an authenticated caller who is the
 * recipient) the request comes first.
 */
export async function emailLocaleForRecipient(
  email: string,
  options?: EmailLocaleOptions
): Promise<EmailLocale> {
  const [saved, request] = await Promise.all([
    savedEmailLocaleHint(email),
    requestEmailLocaleHint(),
  ]);
  return options?.preferRequest
    ? resolveEmailLocale(request, saved)
    : resolveEmailLocale(saved, request);
}

/**
 * Remember the language and formats of the browser the account is using, but
 * only when the account has not got a language saved yet.
 *
 * Mail that no request triggers (a Stripe receipt, a commission notice) can
 * only read what is saved, and most people never press Save in Settings: they
 * pick a country in the header or land on one that was detected. Called at
 * sign-in, this gives them a starting point. It never replaces a saved
 * language, so an explicit choice made in Settings always wins.
 */
export async function rememberAccountLocaleIfAbsent(
  userId: string
): Promise<void> {
  try {
    const hint = await requestEmailLocaleHint();
    // Nothing worth saving when the request carried no language of its own.
    if (!normalizeEmailLanguage(hint.language)) return;
    const request = resolveEmailLocale(hint);

    const row = await prisma.userPreferences.findUnique({
      where: { userId },
      select: { preferences: true },
    });
    const stored = (row?.preferences ?? {}) as Record<string, unknown>;
    if (typeof stored['language'] === 'string' && stored['language']) return;

    const preferences = {
      ...stored,
      language: request.language,
      ...(request.dateFormat && request.timeFormat
        ? { dateFormat: request.dateFormat, timeFormat: request.timeFormat }
        : {}),
      ...(request.timezone && !stored['timezone']
        ? { timezone: request.timezone }
        : {}),
    };
    await prisma.userPreferences.upsert({
      where: { userId },
      create: { userId, preferences },
      update: { preferences },
    });
  } catch (error) {
    console.error('[Email] Could not remember the account language:', error);
  }
}

/** The part of a request this module reads: its cookies (a `NextRequest`). */
interface CookieSource {
  cookies: { get(name: string): { value: string } | undefined };
}

/**
 * Put the browser's active language and formats on the account, so mail that
 * no request triggers (a Stripe receipt, a payout notice sent by the outbox
 * worker) is written in the language the owner is using right now.
 *
 * Called after the session check by the billing and payout routes, and by
 * `track-login` when the visitor picked a language before signing in
 * (`{ explicit: true }`: the choice also takes the display currency). Field by
 * field, only a valid cookie is saved, only a user-pinned timezone is saved
 * (never the IP-detected one), every other stored key is kept, and nothing is
 * written when the account already matches. Never throws: a payment must not
 * fail over a language.
 */
export async function syncAccountLocaleFromRequest(
  userId: string,
  request: CookieSource,
  options: { explicit?: boolean } = {}
): Promise<void> {
  try {
    const cookie = (name: string): string | undefined =>
      request.cookies.get(name)?.value;

    const language = normalizeEmailLanguage(
      cookie(EMAIL_HINT_COOKIES.language)
    );
    const [dateFormat, timeFormat] = (
      cookie(EMAIL_HINT_COOKIES.formats) ?? ''
    ).split('.');
    const formats = {
      dateFormat: normalizeEmailDateFormat(dateFormat),
      timeFormat: normalizeEmailTimeFormat(timeFormat),
    };
    const timezone = normalizeEmailTimezone(
      cookie(EMAIL_HINT_COOKIES.timezone)
    );
    const currencyCookie = cookie(CURRENCY_COOKIE)?.toUpperCase();
    const currency =
      options.explicit && isSupportedCurrency(currencyCookie)
        ? currencyCookie
        : undefined;

    const wanted: Record<string, string> = {
      ...(language ? { language } : {}),
      ...(formats.dateFormat && formats.timeFormat
        ? { dateFormat: formats.dateFormat, timeFormat: formats.timeFormat }
        : {}),
      ...(timezone ? { timezone } : {}),
      ...(currency ? { currency } : {}),
    };
    if (Object.keys(wanted).length === 0) return;

    const row = await prisma.userPreferences.findUnique({
      where: { userId },
      select: { preferences: true },
    });
    const stored = (row?.preferences ?? {}) as Record<string, unknown>;
    const differs = Object.entries(wanted).some(([key, value]) =>
      key === 'language'
        ? normalizeEmailLanguage(stored[key]) !== value
        : stored[key] !== value
    );
    if (!differs) return;

    const preferences: Record<string, Prisma.InputJsonValue> = {
      ...(stored as Record<string, Prisma.InputJsonValue>),
      ...wanted,
    };
    await prisma.userPreferences.upsert({
      where: { userId },
      create: { userId, preferences },
      update: { preferences },
    });
  } catch (error) {
    console.error('[Email] Could not sync the account language:', error);
  }
}
