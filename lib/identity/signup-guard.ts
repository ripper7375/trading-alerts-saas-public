/**
 * The sign-up guard in the web app (order UB-5b): it asks about a first social sign-in, and reads
 * what the e-mail sign-up route forwards to operation-service. The rules are in `checkSignup`
 * (`@trading-alerts/types/user-ban-server`), which operation-service runs too.
 *
 * Nothing here throws: a sign-up is never stopped by a failure of the guard. Nothing about the
 * person is logged.
 *
 * @module lib/identity/signup-guard
 */

import 'server-only';

import { cookies, headers } from 'next/headers';

import {
  SIGNUP_CONTEXT_HEADERS,
  UB_KILL_KEY,
} from '@trading-alerts/types/user-ban';
import {
  CLIENT_IP_PROFILE_VERCEL,
  checkSignup,
  parseKeyring,
  resolveClientIp,
  type SignupAttempt,
  type SignupGuardStore,
  type SignupProvider,
  type SignupVerdict,
} from '@trading-alerts/types/user-ban-server';

import { prisma } from '@/lib/db/prisma';
import { getRedisClient } from '@/lib/redis/client';
import { osFamilyOf } from '@/lib/sample-code/device-traits';
import { parseUserAgent } from '@/lib/security/device-detection';

import { DEVICE_COOKIE_NAME, DIGEST_COOKIE_NAME } from './device-cookies';

/** What the request says about the browser. */
type Browser = Pick<
  SignupAttempt,
  'deviceCookie' | 'digestCookie' | 'osFamily' | 'browser' | 'ip'
>;

/** Longer user agents are cut here, as the sign-in record cuts them. */
const MAX_USER_AGENT_LENGTH = 512;

/** What a cookie this server signed, an address or a family name can be made of. */
const HEADER_SAFE = /^[A-Za-z0-9._:-]{1,256}$/;

/** The longest a sign-up waits to be told the kill switch is not set. */
const KILL_READ_TIMEOUT_MS = 2_000;

/** The name and code only: a database message can quote the values it was given. */
function report(step: string, error: unknown): void {
  console.error(
    `[identity] SIGNUP_GUARD_FAILED (${step}): the sign-up goes on:`,
    error instanceof Error ? error.name : 'unknown',
    (error as { code?: string } | null)?.code ?? ''
  );
}

/** The same forms the sign-in record stores. Empty when there is no request to read. */
async function readBrowser(): Promise<Browser> {
  try {
    const jar = await cookies();
    const requestHeaders = await headers();
    const userAgent = requestHeaders
      .get('user-agent')
      ?.slice(0, MAX_USER_AGENT_LENGTH);
    const client = resolveClientIp(requestHeaders, CLIENT_IP_PROFILE_VERCEL);
    return {
      deviceCookie: jar.get(DEVICE_COOKIE_NAME)?.value,
      digestCookie: jar.get(DIGEST_COOKIE_NAME)?.value,
      ...(userAgent && {
        osFamily: osFamilyOf(userAgent),
        browser: parseUserAgent(userAgent).browser.toLowerCase(),
      }),
      ip: client.trusted ? client.ip : null,
    };
  } catch (error) {
    report('request', error);
    return {};
  }
}

/** False only when Redis answered that the key is not there. */
async function killSwitchMayBeSet(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const found = await Promise.race([
      getRedisClient().exists(UB_KILL_KEY),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('no answer')),
          KILL_READ_TIMEOUT_MS
        );
      }),
    ]);
    return found !== 0;
  } catch (error) {
    report('kill switch', error);
    return true;
  } finally {
    clearTimeout(timer);
  }
}

const store: SignupGuardStore = {
  configValues: async (keys) => {
    const rows = await prisma.systemConfig.findMany({
      where: { key: { in: [...keys] } },
      select: { key: true, value: true },
    });
    return new Map(rows.map((row) => [row.key, row.value]));
  },
  liveRows: async (hashes) => {
    const rows = await prisma.blockedIdentity.findMany({
      where: {
        valueHash: { in: [...hashes] },
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: {
        caseId: true,
        kind: true,
        valueHash: true,
        osFamily: true,
        browser: true,
        shared: true,
        createdAt: true,
        expiresAt: true,
        revokedAt: true,
      },
    });
    return rows as Awaited<ReturnType<SignupGuardStore['liveRows']>>;
  },
  hasAllowance: async (emailHashes, now) =>
    (await prisma.signupAllowance.findFirst({
      where: {
        emailHash: { in: [...emailHashes] },
        expiresAt: { gt: now },
      },
      select: { id: true },
    })) !== null,
  recordEvent: async (record) => {
    await prisma.signupBlockEvent.create({ data: record });
  },
  refusalsStopped: killSwitchMayBeSet,
};

export async function guardOAuthSignup(signup: {
  provider: string;
  providerAccountId: string;
  email: string;
}): Promise<SignupVerdict> {
  return checkSignup(
    store,
    () => parseKeyring(process.env),
    {
      ...(await readBrowser()),
      provider: signup.provider as SignupProvider,
      providerAccountId: signup.providerAccountId,
      email: signup.email,
    },
    (error) => report('check', error)
  );
}

/** Best effort: the record of a sign-up that went on names the account it made. */
export async function linkSignupEvent(
  ref: string,
  userId: string
): Promise<void> {
  try {
    await prisma.signupBlockEvent.updateMany({
      where: { ref },
      data: { userId },
    });
  } catch (error) {
    report('link', error);
  }
}

/**
 * The headers the e-mail sign-up route adds for operation-service. The cookies go as they are:
 * the service checks their signature itself.
 */
export async function signupBrowserHeaders(): Promise<Record<string, string>> {
  const browser = await readBrowser();
  const sent: Record<string, string> = {};
  for (const field of Object.keys(SIGNUP_CONTEXT_HEADERS) as Array<
    keyof typeof SIGNUP_CONTEXT_HEADERS
  >) {
    const value = browser[field];
    // Anything else would fail the call itself, and with it the sign-up.
    if (value && HEADER_SAFE.test(value)) {
      sent[SIGNUP_CONTEXT_HEADERS[field]] = value;
    }
  }
  return sent;
}
