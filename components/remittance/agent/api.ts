/**
 * Browser calls of the agent dashboard (Remittance Agent M4c). Every route checks who is asking;
 * money-service decides. Account changes and withdrawals first trade an authenticator code for a
 * one-use step-up token.
 */

export const AGENT_API = '/api/remittance/agent';
const STEP_UP_HEADER = 'X-Payout-Step-Up';

export type Answer<T> = { ok: true; data: T } | { ok: false; code: string };

export async function callAgent<T>(
  path: string,
  init: { body?: unknown; headers?: Record<string, string> } = {}
): Promise<Answer<T>> {
  try {
    const response = await fetch(
      `${AGENT_API}${path}`,
      init.body === undefined
        ? { cache: 'no-store' }
        : {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...init.headers,
            },
            body: JSON.stringify(init.body),
          }
    );
    const data = (await response.json().catch(() => ({}))) as T & {
      code?: string;
    };
    return response.ok
      ? { ok: true, data }
      : { ok: false, code: data.code ?? String(response.status) };
  } catch {
    return { ok: false, code: 'NETWORK' };
  }
}

export async function callWithStepUp<T>(
  code: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {}
): Promise<Answer<T>> {
  const step = await callAgent<{ stepUpToken: string }>('/step-up', {
    body: { code },
  });
  if (!step.ok) return step;
  return callAgent<T>(path, {
    body,
    headers: { ...headers, [STEP_UP_HEADER]: step.data.stepUpToken },
  });
}
