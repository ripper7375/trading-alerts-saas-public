/**
 * USDT on TRON (TRC-20), Milestone 6a: the formats shared by the schemas and the forms.
 *
 * A transfer is identified by its 64-hex TXID plus the sending wallet, never by a tagged amount
 * (no `8.0001`): money columns stay `Decimal(10, 2)`. Pure: safe in the browser.
 */

import { z } from 'zod';

import { isValidTronAddress } from './tron-address';

export const USDT_TRC20_METHOD = 'USDT_TRC20';
export const TRC20_NETWORK = 'TRC20';
/** On `ResellerSettlement.needsReviewReason` while the settlement stays PENDING_VERIFICATION. */
export const SOURCE_WALLET_MISMATCH = 'SOURCE_WALLET_MISMATCH';

/**
 * A valid TRON address: `T` plus 33 Base58 characters AND a correct Base58Check checksum
 * (`./tron-address.ts`). It keeps the `.test(value)` shape of the regex it replaced (hardening
 * 2026-12-21), so every caller (schemas, ledger import, admin forms) now refuses a mistyped wallet.
 */
export const TRON_ADDRESS_PATTERN: { test(value: string): boolean } = {
  test: (value: string): boolean => isValidTronAddress(value),
};

const TXID_PATTERN = /^[0-9a-f]{64}$/;

export const tronAddressSchema = z.string().trim().refine(isValidTronAddress, {
  message:
    'Not a valid TRC-20 address: it starts with T, has 34 characters and a correct checksum',
});

/** Lower-cased before it is stored, so the unique index sees one spelling per transfer. */
export const usdtTxidSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(TXID_PATTERN, 'A TXID is 64 hexadecimal characters');

export function normalizeTxid(value: string): string | null {
  const text = value.trim().toLowerCase();
  return TXID_PATTERN.test(text) ? text : null;
}
