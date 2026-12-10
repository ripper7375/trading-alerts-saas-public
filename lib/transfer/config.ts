/**
 * Where a Thai transfer is paid to (WP-B2). Every value is a server
 * environment variable, never in git and never in the client bundle:
 *
 *   TH_TRANSFER_PROMPTPAY_ID        the receiving PromptPay id (phone, 13-digit id, 15-digit e-wallet id)
 *   TH_TRANSFER_PAYEE_NAME          the name the customer's banking app will show
 *   TH_TRANSFER_BANK_NAME /
 *   TH_TRANSFER_BANK_ACCOUNT_NO /
 *   TH_TRANSFER_BANK_ACCOUNT_NAME   optional, all three or none: a bank account for customers who do not use a QR
 *
 * The seller is DavinTrade LLC; the payee name is the receiving channel, and
 * the customer is told both before paying.
 *
 * @module lib/transfer/config
 */

import { buildPromptPayPayload } from './promptpay';

export interface TransferConfig {
  promptPayId: string;
  payeeName: string;
  bank: { bankName: string; accountNumber: string; accountName: string } | null;
}

function value(
  env: Record<string, string | undefined>,
  name: string
): string | null {
  const raw = env[name]?.trim();
  return raw ? raw : null;
}

export function transferConfigFrom(
  env: Record<string, string | undefined> = process.env
): TransferConfig | null {
  const promptPayId = value(env, 'TH_TRANSFER_PROMPTPAY_ID');
  const payeeName = value(env, 'TH_TRANSFER_PAYEE_NAME');
  if (promptPayId === null || payeeName === null) return null;

  // A bad id would only fail when the first customer asks for a QR.
  try {
    buildPromptPayPayload({ target: promptPayId, amountThb: 1 });
  } catch {
    return null;
  }

  const bankName = value(env, 'TH_TRANSFER_BANK_NAME');
  const accountNumber = value(env, 'TH_TRANSFER_BANK_ACCOUNT_NO');
  const accountName = value(env, 'TH_TRANSFER_BANK_ACCOUNT_NAME');
  return {
    promptPayId,
    payeeName,
    bank:
      bankName && accountNumber && accountName
        ? { bankName, accountNumber, accountName }
        : null,
  };
}
