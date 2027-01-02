/**
 * The write side of the User Ban console (order UB-3, section 5.3). Every change goes to
 * operation-service with the admin's own session (K1, UB3-2): it checks the admin again, applies
 * the rules and writes the audit row. Callers check `requireAdmin()` first.
 *
 * `gate: 'failed'` means the database is committed but the live gate was not written: one `resync`
 * is tried here (UB3-4), and if that fails too the answer keeps saying `failed`. A write is never
 * sent twice: a 504 is an unknown outcome and the console reloads the case.
 */

import 'server-only';

import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  callOperationServiceWithTokenStatus,
  getOperationServiceToken,
} from '@/lib/operation-service/client';

import { banJson } from './api';
import {
  CASE_REF_PATTERN,
  USER_BAN_STEP_UP_HEADER,
  type BanActionAnswer,
} from './types';

const SERVICE = '/internal/user-ban';

export type BanServiceAction =
  | 'ban'
  | 'unban'
  | 'keep-suspended'
  | 'terminate'
  | 'block-candidates'
  | 'cancel-termination-request'
  | 'undo-terminate'
  | 'resync'
  | 'note'
  | 'billing-pause'
  | 'billing-resume'
  | 'allow-signup'
  | 'remove-block-entry'
  | 'review-signals';

/** The version of the case the admin was looking at (UB3-3). */
export const expectedVersionSchema = z.number().int().min(0);

/** The case reference of the route, or null. */
export async function caseRefOf(
  params: Promise<{ ref: string }>
): Promise<string | null> {
  const { ref } = await params;
  return CASE_REF_PATTERN.test(ref) ? ref : null;
}

/** The body of the request; `undefined` when it is not JSON. */
export async function readBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export const noSuchCase = (): NextResponse =>
  banJson({ error: 'No such case' }, 404);

export const invalidBody = (): NextResponse =>
  banJson({ error: 'Invalid request' }, 400);

/** The step-up proof the browser sent, or the refusal to answer with. */
export function stepUpOf(request: NextRequest): string | NextResponse {
  return (
    request.headers.get(USER_BAN_STEP_UP_HEADER) ??
    banJson(
      {
        error: 'A fresh identity check is required for this action',
        code: 'STEP_UP_REQUIRED',
      },
      401
    )
  );
}

async function send(
  action: BanServiceAction,
  token: string,
  payload: object,
  headers: Record<string, string> = {}
): Promise<BanActionAnswer> {
  const { body } = await callOperationServiceWithTokenStatus<BanActionAnswer>(
    `${SERVICE}/${action}`,
    token,
    { method: 'POST', body: JSON.stringify(payload), headers }
  );
  return body;
}

/** Sends one action and answers what operation-service answered. Its refusals are thrown. */
export async function forwardBanAction(
  action: BanServiceAction,
  payload: object,
  stepUpToken?: string
): Promise<NextResponse> {
  const token = await getOperationServiceToken();
  if (!token) return banJson({ error: 'Unauthorized' }, 401);

  const answer = await send(
    action,
    token,
    payload,
    stepUpToken ? { [USER_BAN_STEP_UP_HEADER]: stepUpToken } : {}
  );
  if (action === 'resync' || answer.gate !== 'failed' || !answer.caseRef) {
    return banJson(answer);
  }

  try {
    const { gate } = await send('resync', token, { caseRef: answer.caseRef });
    return banJson({ ...answer, gate });
  } catch (error) {
    console.error(`[user-ban] resync after ${action} failed:`, error);
    return banJson(answer);
  }
}
