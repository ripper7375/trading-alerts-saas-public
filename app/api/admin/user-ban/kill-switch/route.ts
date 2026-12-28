import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { invalidBody, readBody } from '@/lib/admin/user-ban/actions';
import { banError, banJson } from '@/lib/admin/user-ban/api';
import {
  KillSwitchUnavailableError,
  readKillSwitch,
  setKillSwitch,
} from '@/lib/admin/user-ban/kill-switch';
import { spendBanStepUp } from '@/lib/admin/user-ban/step-up';
import { requireAdmin } from '@/lib/auth/session';

/**
 * GET and POST {on} /api/admin/user-ban/kill-switch (order UB-3, section 5.4; admin only). A change
 * needs a fresh identity check in `X-UserBan-Step-Up`. With Redis unreachable both answer 503 and
 * the state is `unknown`.
 */

const bodySchema = z.object({ on: z.boolean() }).strict();

const unavailable = (): NextResponse =>
  banJson(
    {
      state: 'unknown',
      error: 'Redis is not answering',
      code: 'KILL_SWITCH_UNAVAILABLE',
    },
    503
  );

export async function GET(): Promise<NextResponse> {
  try {
    await requireAdmin();
    const state = await readKillSwitch();
    return state === 'unknown' ? unavailable() : banJson({ state });
  } catch (error) {
    return banError(error, 'kill-switch');
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireAdmin();

    const parsed = bodySchema.safeParse(await readBody(request));
    if (!parsed.success) return invalidBody();
    const { on } = parsed.data;

    const refused = await spendBanStepUp(request, session.user.id);
    if (refused) return refused;

    await setKillSwitch(on, session.user.id);
    return banJson({ state: on ? 'on' : 'off' });
  } catch (error) {
    if (error instanceof KillSwitchUnavailableError) return unavailable();
    return banError(error, 'kill-switch');
  }
}
