import type { NextRequest, NextResponse } from 'next/server';
import { SIGNUP_GUARD_MODES } from '@trading-alerts/types/user-ban';
import { z } from 'zod';

import { readBody } from '@/lib/admin/user-ban/actions';
import { banError, banJson } from '@/lib/admin/user-ban/api';
import {
  BanSettingsRefusal,
  prepareBanSettings,
  readBanSettings,
  writeBanSettings,
} from '@/lib/admin/user-ban/settings';
import { spendBanStepUp } from '@/lib/admin/user-ban/step-up';
import { BAN_REASON_MAX, BAN_TEXT_MIN } from '@/lib/admin/user-ban/types';
import { requireAdmin } from '@/lib/auth/session';

/**
 * GET and PUT /api/admin/user-ban/settings (order UB-3, section 5.4; admin only).
 *
 * PUT takes any of the K7 settings plus `reason` and the `version` that was read, and needs a fresh
 * identity check in `X-UserBan-Step-Up`. Nothing else is accepted.
 */

const text = z.string().trim().min(BAN_TEXT_MIN).max(BAN_REASON_MAX);

const bodySchema = z
  .object({
    requiredApprovals: z.number().optional(),
    allowedAdminIds: z.array(z.string().min(1).max(64)).max(100).optional(),
    undoHours: z.number().optional(),
    allowlist: z
      .array(
        z
          .object({
            userId: z.string().trim().min(1).max(64),
            reason: text,
            expiresAt: z.string().datetime(),
          })
          .strict()
      )
      .max(500)
      .optional(),
    renewalAlertHours: z.number().optional(),
    // `cancel_now` is in the registry but not built, so it is not accepted here.
    billingOnTerminate: z
      .enum(['cancel_after_undo_window', 'flag_only'])
      .optional(),
    identityCapture: z.boolean().optional(),
    signupGuard: z.enum(SIGNUP_GUARD_MODES).optional(),
    // The registry knows enforcing modes too; nothing enforces yet, so they are not accepted here.
    mode: z.enum(['off', 'shadow']).optional(),
    decoyPaths: z.array(z.string().trim().max(200)).max(500).optional(),
    reason: text,
    expectedVersion: z.string().datetime().nullable(),
  })
  .strict()
  .refine(({ reason: _reason, expectedVersion: _version, ...changes }) =>
    Object.values(changes).some((value) => value !== undefined)
  );

const failure = (error: unknown): NextResponse =>
  error instanceof BanSettingsRefusal
    ? banJson({ error: error.message, code: error.code }, error.status)
    : banError(error, 'settings');

export async function GET(): Promise<NextResponse> {
  try {
    const session = await requireAdmin();
    return banJson(await readBanSettings(session.user.id));
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireAdmin();
    const admin = {
      id: session.user.id,
      email: session.user.email ?? session.user.id,
    };

    const parsed = bodySchema.safeParse(await readBody(request));
    if (!parsed.success) {
      return banJson({ error: 'Invalid request', code: 'INVALID_INPUT' }, 400);
    }
    // Checked before the proof is spent: a refused value does not cost a code.
    const prepared = await prepareBanSettings(parsed.data, admin.id);

    const refused = await spendBanStepUp(request, admin.id);
    if (refused) return refused;

    return banJson(await writeBanSettings(prepared, admin));
  } catch (error) {
    return failure(error);
  }
}
