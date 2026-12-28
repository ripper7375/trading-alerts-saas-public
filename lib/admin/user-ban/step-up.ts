/**
 * The fresh identity check of the changes the monolith makes itself (order UB-3, section 5.4): the
 * same one-use token the step-up route mints for terminate (UB3-7), checked and spent here. The
 * caller has run `requireAdmin()`.
 */

import 'server-only';

import type { NextRequest, NextResponse } from 'next/server';

import {
  TwoFactorUnavailableError,
  consumeUserBanStepUp,
} from '@/lib/auth/two-factor-token';

import { banJson } from './api';
import { USER_BAN_STEP_UP_HEADER } from './types';

/** `null` when the check passed; otherwise the refusal to answer with. */
export async function spendBanStepUp(
  request: NextRequest,
  adminId: string
): Promise<NextResponse | null> {
  const token = request.headers.get(USER_BAN_STEP_UP_HEADER);
  try {
    if (token && (await consumeUserBanStepUp({ token, userId: adminId }))) {
      return null;
    }
  } catch (error) {
    if (!(error instanceof TwoFactorUnavailableError)) throw error;
    console.error('[user-ban] step-up: Redis unavailable');
    return banJson(
      {
        error:
          'The identity check is temporarily unavailable. Please try again.',
        code: 'STEP_UP_UNAVAILABLE',
      },
      503
    );
  }
  return banJson(
    {
      error: 'A fresh identity check is required for this action',
      code: 'STEP_UP_REQUIRED',
    },
    401
  );
}
