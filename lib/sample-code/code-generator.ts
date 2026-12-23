/**
 * Free sample codes: generation (blueprint AD-04).
 *
 * A code reads `FREE-<TAG>-<10 characters>`: visibly free, and never a paid reseller code
 * (`DAVIN-<HANDLE>-...`). `TAG` is the reseller's `partnerHandle`, or `DAVIN` for codes the admin
 * holds (`DAVIN` is a reserved handle, so no reseller can have it). The 10 characters use the
 * reseller codes' 31-symbol alphabet, drawn with `crypto.randomInt` (about 49.5 bits).
 * `SAMPLE_CODE_PATTERN` is the expression of `SampleCode_format_chk`; a test pins the two together.
 *
 * No `server-only` import: the pure parts are shared with the unit tests. `normalizeSampleCode`
 * undoes typed or pasted input the same way the reseller codes do (`canonicalizeTypedCode`).
 *
 * @module lib/sample-code/code-generator
 */

import { randomInt } from 'crypto';

import {
  RESELLER_CODE_ALPHABET,
  RESELLER_CODE_SUFFIX_LENGTH,
  canonicalizeTypedCode,
  isValidPartnerHandle,
} from '@/lib/reseller/code-generator';

export const SAMPLE_CODE_ADMIN_TAG = 'DAVIN';

/** The same expression as `SampleCode_format_chk` in the M1 migration. */
export const SAMPLE_CODE_PATTERN = /^FREE-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}$/;

/** How a canonical sample code starts (a paid reseller code starts with `DAVIN-`). */
export const SAMPLE_CODE_PREFIX = 'FREE-';

/** The canonical form of a typed or pasted sample code, or null when it is not one. */
export function normalizeSampleCode(raw: unknown): string | null {
  const canonical = canonicalizeTypedCode(raw);
  return canonical !== null && SAMPLE_CODE_PATTERN.test(canonical)
    ? canonical
    : null;
}

/** A free or paid code anywhere inside a text. */
const CODE_IN_TEXT = /(?:FREE|DAVIN)-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}/gi;

export type SampleCodeHolder =
  | { type: 'ADMIN' }
  | { type: 'RESELLER'; handle: string };

type Pick = (max: number) => number;

const randomPick: Pick = (max) => randomInt(max);

function draw(length: number, pick: Pick): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += RESELLER_CODE_ALPHABET.charAt(pick(RESELLER_CODE_ALPHABET.length));
  }
  return out;
}

/**
 * One new code for `holder`.
 *
 * @throws Error when a reseller's handle is not a valid, unreserved partner handle.
 */
export function generateSampleCode(
  holder: SampleCodeHolder,
  pick: Pick = randomPick
): string {
  let tag = SAMPLE_CODE_ADMIN_TAG;
  if (holder.type === 'RESELLER') {
    if (!isValidPartnerHandle(holder.handle)) {
      throw new Error('Invalid partner handle');
    }
    tag = holder.handle;
  }
  return `FREE-${tag}-${draw(RESELLER_CODE_SUFFIX_LENGTH, pick)}`;
}

/** `FS-<UTC date>-<4 symbols>`, the label of one issue. Uniqueness is the database's. */
export function generateBatchNumber(
  now: Date,
  pick: Pick = randomPick
): string {
  const day = now.toISOString().slice(0, 10).replace(/-/g, '');
  return `FS-${day}-${draw(4, pick)}`;
}

/** The chat label of the code at `index` (0-based) in a batch: `<batchNumber>-001`. */
export function sequenceLabelFor(batchNumber: string, index: number): string {
  return `${batchNumber}-${String(index + 1).padStart(3, '0')}`;
}

/** `text` with every code replaced, for audit metadata and logs. */
export function redactCodes(text: string): string {
  return text.replace(CODE_IN_TEXT, '[code]');
}
