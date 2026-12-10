/**
 * PromptPay payload (WP-B2): the Thai QR Payment merchant-presented format,
 * which is EMVCo's TLV with a PromptPay merchant account (tag 29) and a
 * CRC-16/CCITT-FALSE at the end.
 *
 * Built on the server with the amount, so the customer scans a QR that already
 * says how much to pay. No dependency: the format is a handful of fields and
 * the whole payload is verified by `crc16` and `parseTlv`, which the tests use
 * as an independent reader.
 *
 * Caveat that no code can remove: a QR for a PERSONAL PromptPay id does not
 * carry our order reference to the bank statement. Matching rests on amount,
 * time, slip and the bank's transaction reference.
 *
 * Pure, no imports.
 *
 * @module lib/transfer/promptpay
 */

/** PromptPay application id inside the merchant account template. */
const PROMPTPAY_AID = 'A000000677010111';
const THAILAND = 'TH';
const BAHT = '764';
/** The amount field is at most 13 characters in EMVCo. */
const MAX_AMOUNT_THB = 9_999_999_999;

export interface TlvField {
  tag: string;
  value: string;
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection), 4 upper-case hex digits. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Read `tag(2) length(2) value` records; refuses a length that runs past the end. */
export function parseTlv(text: string): TlvField[] {
  const out: TlvField[] = [];
  let i = 0;
  while (i < text.length) {
    const tag = text.slice(i, i + 2);
    const length = Number.parseInt(text.slice(i + 2, i + 4), 10);
    if (
      tag.length < 2 ||
      Number.isNaN(length) ||
      i + 4 + length > text.length
    ) {
      throw new Error('TLV length runs past the end of the payload');
    }
    out.push({ tag, value: text.slice(i + 4, i + 4 + length) });
    i += 4 + length;
  }
  return out;
}

function field(tag: string, value: string): string {
  if (value.length > 99)
    throw new Error(`TLV value for tag ${tag} is too long`);
  return `${tag}${String(value.length).padStart(2, '0')}${value}`;
}

/** Sub-tag and value for the receiver: phone (01), national/tax id (02), e-wallet (03). */
function receiver(target: string): { subTag: string; value: string } {
  const digits = target.replace(/[\s-]/g, '');
  const international = digits.startsWith('+66')
    ? `0${digits.slice(3)}`
    : digits;
  if (/^0\d{9}$/.test(international)) {
    return { subTag: '01', value: `0066${international.slice(1)}` };
  }
  if (/^\d{13}$/.test(digits)) return { subTag: '02', value: digits };
  if (/^\d{15}$/.test(digits)) return { subTag: '03', value: digits };
  throw new Error(
    'PromptPay target must be a 10-digit phone number, a 13-digit id or a 15-digit e-wallet id'
  );
}

/** `1500` -> `1500.00`; refuses anything that is not a positive whole number of satang. */
function formatAmount(amountThb: number): string {
  if (
    !Number.isFinite(amountThb) ||
    amountThb <= 0 ||
    amountThb > MAX_AMOUNT_THB ||
    Math.abs(amountThb * 100 - Math.round(amountThb * 100)) > 1e-6
  ) {
    throw new Error(
      'PromptPay amount must be a positive number of baht with at most two decimals'
    );
  }
  return amountThb.toFixed(2);
}

export function buildPromptPayPayload(input: {
  /** phone, 13-digit id or 15-digit e-wallet id of the receiving PromptPay account */
  target: string;
  /** omit for a static QR the payer types the amount into */
  amountThb?: number;
}): string {
  const { subTag, value } = receiver(input.target);
  const dynamic = input.amountThb !== undefined;

  const body =
    field('00', '01') +
    field('01', dynamic ? '12' : '11') +
    field('29', field('00', PROMPTPAY_AID) + field(subTag, value)) +
    field('53', BAHT) +
    (dynamic ? field('54', formatAmount(input.amountThb!)) : '') +
    field('58', THAILAND) +
    '6304';
  return body + crc16(body);
}
