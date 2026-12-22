/**
 * What a screen recording really is, from its first bytes (View Bonus v2 M2). A sibling of
 * `lib/transfer/slip-image.ts`: the browser's declared type is never trusted.
 *
 *  - MP4 / MOV: `ftyp` at bytes 4..7 AND an allowlisted major brand at bytes 8..11. `ftyp` alone
 *    is not enough: HEIC, AVIF and M4A files have it too.
 *  - WebM: the EBML magic `1A 45 DF A3`.
 *
 * Pure (no I/O), so both the server and tests can use it.
 */

/** How many leading bytes the check needs (the route asks R2 for `bytes=0-63`). */
export const EVIDENCE_HEADER_BYTES = 64;

const MAJOR_BRANDS = new Set([
  'isom',
  'iso2',
  'mp41',
  'mp42',
  'avc1',
  'qt  ',
  'M4V ',
]);

const WEBM_MAGIC = [0x1a, 0x45, 0xdf, 0xa3];

export type EvidenceVideoCheck =
  | {
      ok: true;
      contentType: 'video/mp4' | 'video/quicktime' | 'video/webm';
      extension: 'mp4' | 'mov' | 'webm';
    }
  | { ok: false };

const ascii = (bytes: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...bytes.subarray(from, to));

export function checkEvidenceVideo(header: Uint8Array): EvidenceVideoCheck {
  if (
    header.length >= WEBM_MAGIC.length &&
    WEBM_MAGIC.every((b, i) => header[i] === b)
  ) {
    return { ok: true, contentType: 'video/webm', extension: 'webm' };
  }
  if (header.length < 12 || ascii(header, 4, 8) !== 'ftyp')
    return { ok: false };
  const brand = ascii(header, 8, 12);
  if (!MAJOR_BRANDS.has(brand)) return { ok: false };
  return brand === 'qt  '
    ? { ok: true, contentType: 'video/quicktime', extension: 'mov' }
    : { ok: true, contentType: 'video/mp4', extension: 'mp4' };
}

/** The file extension of a declared (signed) content type. */
export function extensionOfVideoType(contentType: string): string {
  if (contentType === 'video/quicktime') return 'mov';
  return contentType === 'video/webm' ? 'webm' : 'mp4';
}
