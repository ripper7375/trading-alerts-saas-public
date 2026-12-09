/**
 * @jest-environment node
 */

/**
 * WP-B2: a payment slip is checked by CONTENT, never by the name or the
 * Content-Type the browser claimed: JPEG, PNG or WebP only, at most 4 MB.
 */

import {
  MAX_SLIP_BYTES,
  checkSlipImage,
  slipSha256,
} from '@/lib/transfer/slip-image';

const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(60),
]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(60),
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0, 0, 0]),
  Buffer.from('WEBP'),
  Buffer.alloc(60),
]);

describe('checkSlipImage', () => {
  it.each([
    ['JPEG', JPEG, 'image/jpeg', 'jpg'],
    ['PNG', PNG, 'image/png', 'png'],
    ['WebP', WEBP, 'image/webp', 'webp'],
  ])('accepts a %s by its content', (_name, bytes, contentType, extension) => {
    expect(checkSlipImage(bytes)).toEqual({ ok: true, contentType, extension });
  });

  it('refuses a PDF, a GIF, SVG, HTML and text, whatever they were called', () => {
    for (const bytes of [
      Buffer.from('%PDF-1.7 ...'),
      Buffer.from('GIF89a......'),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      Buffer.from('<html><script>alert(1)</script></html>'),
      Buffer.from('just some text, not an image'),
    ]) {
      expect(checkSlipImage(bytes)).toEqual({
        ok: false,
        reason: 'NOT_AN_IMAGE',
      });
    }
  });

  it('refuses a RIFF file that is not WebP (a WAV, say)', () => {
    const wav = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.alloc(4),
      Buffer.from('WAVE'),
    ]);
    expect(checkSlipImage(wav)).toEqual({ ok: false, reason: 'NOT_AN_IMAGE' });
  });

  it('refuses an empty or too-short file', () => {
    expect(checkSlipImage(Buffer.alloc(0))).toEqual({
      ok: false,
      reason: 'NOT_AN_IMAGE',
    });
    expect(checkSlipImage(Buffer.from([0xff, 0xd8]))).toEqual({
      ok: false,
      reason: 'NOT_AN_IMAGE',
    });
  });

  it('allows exactly 4 MB and refuses one byte more', () => {
    expect(MAX_SLIP_BYTES).toBe(4 * 1024 * 1024);
    const exact = Buffer.concat([
      JPEG,
      Buffer.alloc(MAX_SLIP_BYTES - JPEG.length),
    ]);
    expect(exact.length).toBe(MAX_SLIP_BYTES);
    expect(checkSlipImage(exact).ok).toBe(true);
    expect(checkSlipImage(Buffer.concat([exact, Buffer.alloc(1)]))).toEqual({
      ok: false,
      reason: 'TOO_LARGE',
    });
  });

  it('checks size before content, so a huge non-image is TOO_LARGE not NOT_AN_IMAGE', () => {
    expect(checkSlipImage(Buffer.alloc(MAX_SLIP_BYTES + 1))).toEqual({
      ok: false,
      reason: 'TOO_LARGE',
    });
  });
});

describe('slipSha256', () => {
  it('is the lower-case hex SHA-256 of the bytes', () => {
    expect(slipSha256(Buffer.from('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });
});
