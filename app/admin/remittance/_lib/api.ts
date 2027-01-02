/**
 * Browser-side helpers of the Remittance Agent admin console (Milestone 4c). Admin pages carry
 * English text only. Every privileged call trades a fresh authenticator code for a one-use
 * `money-service:remittance-admin` token first.
 */

import { adminApi, type ApiResult } from '@/app/admin/resellers/_lib/api';
import { PAYOUT_STEP_UP_HEADER } from '@/app/admin/disbursement/batches/payout-step-up';

export { adminApi, fmtDateTime } from '@/app/admin/resellers/_lib/api';

export const REMIT_API = '/api/admin/remittance';

export async function remitStepUp<T = Record<string, unknown>>(
  code: string,
  path: string,
  json?: unknown,
  method: 'POST' | 'PATCH' = 'POST',
  headers: Record<string, string> = {}
): Promise<ApiResult<T>> {
  const step = await adminApi<{ stepUpToken?: string }>(
    `${REMIT_API}/step-up`,
    { json: { code } }
  );
  if (!step.ok || !step.data?.stepUpToken) {
    return {
      ok: false,
      status: step.status,
      data: null,
      error: step.error ?? 'Could not confirm your identity',
      code: step.code,
    };
  }
  return adminApi<T>(path, {
    method,
    ...(json === undefined ? {} : { json }),
    headers: {
      ...headers,
      [PAYOUT_STEP_UP_HEADER]: step.data.stepUpToken,
    },
  });
}

/** Money decisions carry a key, so a lost answer can be sent again safely. */
export const idempotencyHeader = (): Record<string, string> => ({
  'Idempotency-Key': crypto.randomUUID(),
});

/** Opens a short-lived file link in a new tab without handing it our window. */
export async function openProof(reference: string): Promise<string | null> {
  // Opened at once, inside the click: a tab opened after the request is blocked as a pop-up.
  const tab = window.open('about:blank', '_blank');
  if (tab) tab.opener = null;
  const answer = await adminApi<{ url: string }>(
    `${REMIT_API}/orders/${encodeURIComponent(reference)}/proof-url`
  );
  if (answer.ok && answer.data && tab) {
    tab.location.href = answer.data.url;
    return null;
  }
  tab?.close();
  return answer.error ?? 'Allow pop-ups to open the file';
}
