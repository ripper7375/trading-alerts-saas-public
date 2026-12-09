/**
 * Payment slip images (WP-B2): JPEG, PNG or WebP, recognised by their first
 * bytes, at most 4 MB. The file name and the Content-Type the browser sent are
 * never consulted: they are attacker-controlled. SVG, HTML, PDF and GIF are
 * refused because they can carry script or are not what a bank app produces.
 *
 * Server only (Node `crypto`).
 *
 * @module lib/transfer/slip-image
 */

import { createHash } from 'crypto';

export const MAX_SLIP_BYTES = 4 * 1024 * 1024;

export type SlipImageCheck =
  | {
      ok: true;
      contentType: 'image/jpeg' | 'image/png' | 'image/webp';
      extension: 'jpg' | 'png' | 'webp';
    }
  | { ok: false; reason: 'TOO_LARGE' | 'NOT_AN_IMAGE' };

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, magic: number[]): boolean {
  return bytes.length >= magic.length && magic.every((b, i) => bytes[i] === b);
}

function ascii(bytes: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...bytes.subarray(from, to));
}

export function checkSlipImage(bytes: Uint8Array): SlipImageCheck {
  if (bytes.length > MAX_SLIP_BYTES) return { ok: false, reason: 'TOO_LARGE' };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { ok: true, contentType: 'image/jpeg', extension: 'jpg' };
  }
  if (startsWith(bytes, PNG_MAGIC)) {
    return { ok: true, contentType: 'image/png', extension: 'png' };
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === 'RIFF' &&
    ascii(bytes, 8, 12) === 'WEBP'
  ) {
    return { ok: true, contentType: 'image/webp', extension: 'webp' };
  }
  return { ok: false, reason: 'NOT_AN_IMAGE' };
}

/** Lower-case hex SHA-256: the column that stops one slip paying two orders. */
export function slipSha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
