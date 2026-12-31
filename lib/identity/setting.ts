/**
 * The `user_ban.identity_capture` setting: whether the sign-up and sign-in pages record the browser
 * an account uses. Off unless the stored row says `true`, and off when it cannot be read.
 *
 * @module lib/identity/setting
 */

import 'server-only';

import { resolveUbConfig } from '@trading-alerts/types/user-ban';

import { prisma } from '@/lib/db/prisma';

export const IDENTITY_CAPTURE_KEY = 'user_ban.identity_capture';

export async function isIdentityCaptureOn(): Promise<boolean> {
  try {
    const row = await prisma.systemConfig.findUnique({
      where: { key: IDENTITY_CAPTURE_KEY },
      select: { value: true },
    });
    return resolveUbConfig(IDENTITY_CAPTURE_KEY, row?.value).value === true;
  } catch (error) {
    console.warn(
      '[identity] the setting cannot be read:',
      error instanceof Error ? error.name : 'unknown'
    );
    return false;
  }
}
