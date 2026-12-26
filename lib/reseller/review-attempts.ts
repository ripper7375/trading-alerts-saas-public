/**
 * The genuine codes a customer tried that could not be used (already used, cancelled, expired). The
 * record exists only so that customer can rate the reseller (D21); it holds no code text and is
 * removed with the account (D24).
 *
 * @module lib/reseller/review-attempts
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

/**
 * One row per customer and code; a second try changes nothing. Best effort: the redeem answer never
 * depends on it.
 */
export async function recordCodeAttempt(input: {
  userId: string;
  codeId: string;
  resellerId: string;
  answer: 'UNAVAILABLE' | 'USED';
  country: string | null;
}): Promise<void> {
  const { userId, codeId } = input;
  try {
    await prisma.resellerCodeAttempt.upsert({
      where: { userId_codeId: { userId, codeId } },
      create: input,
      update: {},
    });
  } catch (error) {
    console.error(
      '[Reseller] attempt not recorded:',
      error instanceof Error ? error.name : 'unknown error'
    );
  }
}
