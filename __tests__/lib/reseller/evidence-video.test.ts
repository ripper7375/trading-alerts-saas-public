/**
 * @jest-environment node
 */

/**
 * Container magic bytes of a screen recording (View Bonus v2 M2): MP4 / MOV need `ftyp` AND an
 * allowlisted major brand (HEIC, AVIF and M4A also have `ftyp`); WebM needs the EBML magic.
 */

import {
  checkEvidenceVideo,
  extensionOfVideoType,
} from '@/lib/reseller/evidence-video';

const ftyp = (brand: string): Uint8Array =>
  new Uint8Array([
    0,
    0,
    0,
    24,
    ...[...'ftyp'].map((c) => c.charCodeAt(0)),
    ...[...brand].map((c) => c.charCodeAt(0)),
    0,
    0,
    0,
    0,
  ]);

describe('checkEvidenceVideo', () => {
  it.each(['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V '])(
    'accepts MP4 brand %j',
    (brand) => {
      expect(checkEvidenceVideo(ftyp(brand))).toEqual({
        ok: true,
        contentType: 'video/mp4',
        extension: 'mp4',
      });
    }
  );

  it('accepts a QuickTime (iPhone) recording as MOV', () => {
    expect(checkEvidenceVideo(ftyp('qt  '))).toEqual({
      ok: true,
      contentType: 'video/quicktime',
      extension: 'mov',
    });
  });

  it('accepts WebM', () => {
    expect(
      checkEvidenceVideo(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0]))
    ).toEqual({ ok: true, contentType: 'video/webm', extension: 'webm' });
  });

  it.each([
    'heic',
    'heix',
    'mif1',
    'avif',
    'avis',
    'M4A ',
    'M4B ',
    'dash',
    '3gp4',
  ])(
    'refuses the ftyp brand %j (an image, audio or unlisted container)',
    (brand) => {
      expect(checkEvidenceVideo(ftyp(brand))).toEqual({ ok: false });
    }
  );

  it.each([
    ['a PNG', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    [
      'a JPEG',
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]),
    ],
    ['an empty file', new Uint8Array(0)],
    ['a short header', new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])],
    [
      'ftyp in the wrong place',
      new Uint8Array([...'ftypisom____'].map((c) => c.charCodeAt(0))),
    ],
  ])('refuses %s', (_name, bytes) => {
    expect(checkEvidenceVideo(bytes)).toEqual({ ok: false });
  });

  it('names the extension of each declared type', () => {
    expect(extensionOfVideoType('video/mp4')).toBe('mp4');
    expect(extensionOfVideoType('video/quicktime')).toBe('mov');
    expect(extensionOfVideoType('video/webm')).toBe('webm');
  });
});
