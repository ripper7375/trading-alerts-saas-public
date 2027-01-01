/**
 * @jest-environment node
 */
/**
 * UB-6b, rule UB-UPL-001: which uploaded files are recorded. A file that is only of an
 * unsupported type never is.
 */

import { createHash } from 'node:crypto';

import { parseUbSignalEnvelope } from '@trading-alerts/types/user-ban';

const mockEmit = jest.fn();
const mockAfter = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  after: (task: () => unknown) => mockAfter(task),
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
}));

import { checkUploadContent } from '@/lib/security/user-ban/upload-check';
import { reportUpload } from '@/lib/security/user-ban/upload-signal';

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const bytes = (...parts: Array<number[] | string>): Uint8Array =>
  Uint8Array.from(
    parts.flatMap((part) => (typeof part === 'string' ? [...text(part)] : part))
  );

const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const filler = Array.from({ length: 200 }, (_, i) => (i * 37) % 251);

/** A Windows program: `MZ`, and `PE\0\0` where the header at 0x3C says. */
const PROGRAM = (() => {
  const file = new Uint8Array(256);
  file.set([0x4d, 0x5a], 0);
  file.set([0x80, 0, 0, 0], 0x3c);
  file.set([0x50, 0x45, 0, 0], 0x80);
  return file;
})();

const SVG_PLAIN =
  '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>';
const SVG_SCRIPT =
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>';

type Case = [
  name: string,
  content: Uint8Array,
  fileName: string,
  type?: string,
];

describe('a file that is only unsupported, or an ordinary image, is not recorded', () => {
  const harmless: Case[] = [
    ['a JPEG', bytes(JPEG, filler), 'slip.jpg', 'image/jpeg'],
    ['a PNG', bytes(PNG, filler), 'slip.png', 'image/png'],
    ['a WebP', bytes('RIFF', [0, 0, 0, 0], 'WEBP', filler), 'a.webp'],
    ['a PDF', bytes('%PDF-1.7\n', filler), 'statement.pdf'],
    ['a HEIC photo', bytes([0, 0, 0, 24], 'ftypheic', filler), 'IMG_1.HEIC'],
    ['a GIF', bytes('GIF89a', filler), 'a.gif', 'image/gif'],
    ['a spreadsheet', bytes([0x50, 0x4b, 3, 4], filler), 'bank.xlsx'],
    ['a saved web page', text('<!DOCTYPE html><html></html>'), 'bank.html'],
    ['a saved web page with script', text('<script>x()</script>'), 'a.htm'],
    ['a plain SVG', text(SVG_PLAIN), 'logo.svg', 'image/svg+xml'],
    ['a text file named as an image', text('MZ is a text'), 'note.jpg'],
    ['a name with two dots', bytes(JPEG), 'my..slip.jpg'],
    ['a Thai name', bytes(JPEG), 'สลิปโอนเงิน (1).jpg'],
    ['nothing at all', new Uint8Array(0), ''],
  ];

  // A rest parameter: a fourth named one would be taken for Jest's `done`.
  it.each(harmless)('%s', (...[, content, fileName, type]: Case) => {
    expect(
      checkUploadContent({ bytes: content, name: fileName, type })
    ).toBeNull();
  });
});

describe('script, markup or a program posing as an image or PDF is recorded', () => {
  const hostile: Array<[...Case, string]> = [
    [
      'PHP as .jpg',
      text('<?php system($_GET["c"]);'),
      'a.jpg',
      '',
      'upload.script',
    ],
    [
      'a shell script',
      text('#!/bin/sh\nid\n'),
      'slip.png',
      '',
      'upload.script',
    ],
    [
      'a script tag',
      text('\ufeff  <script>x()</script>'),
      'a.pdf',
      '',
      'upload.script',
    ],
    ['HTML', text('<!DOCTYPE html><body>'), 'a.webp', '', 'upload.markup'],
    [
      'HTML named by type',
      text('<html></html>'),
      'a',
      'image/png',
      'upload.markup',
    ],
    [
      'SVG with script',
      text(SVG_SCRIPT),
      'a.svg',
      'image/svg+xml',
      'upload.script',
    ],
    ['SVG as .png', text(SVG_PLAIN), 'a.png', '', 'upload.markup'],
    ['a Windows program', PROGRAM, 'slip.jpg', '', 'upload.executable'],
    [
      'a Linux program',
      bytes([0x7f], 'ELF', [2, 1, 1]),
      'a.pdf',
      '',
      'upload.executable',
    ],
    [
      'a macOS program',
      bytes([0xcf, 0xfa, 0xed, 0xfe], filler),
      'a.jpg',
      '',
      'upload.executable',
    ],
    [
      'PHP inside a JPEG',
      bytes(JPEG, filler, '<?php echo 1;'),
      'a.jpg',
      '',
      'upload.script',
    ],
    [
      'script inside a PNG',
      bytes(PNG, filler, '<SCRIPT>x()</SCRIPT>'),
      'a.png',
      '',
      'upload.script',
    ],
    [
      'a script tag in capitals',
      text('<SCRIPT>x()</SCRIPT>'),
      'a.pdf',
      '',
      'upload.script',
    ],
    [
      'SVG with script in capitals',
      text(SVG_SCRIPT.toUpperCase()),
      'a.svg',
      'image/svg+xml',
      'upload.script',
    ],
  ];

  it.each(hostile)('%s', (_name, content, fileName, type, matchClass) => {
    expect(
      checkUploadContent({ bytes: content, name: fileName, type })
    ).toMatchObject({ matchClass });
  });

  it.each([
    '../../etc/passwd',
    '..\\boot.ini',
    'a/../b.jpg',
    'x\u0000.jpg',
    '..%2fx.png',
  ])('a name that leaves its folder: %j', (fileName) => {
    expect(
      checkUploadContent({ bytes: bytes(JPEG), name: fileName })
    ).toMatchObject({
      matchClass: 'upload.traversal-name',
      field: 'file.name',
      extract: fileName,
      value: fileName,
    });
  });

  it('takes the extract from the script, not from what is before it', () => {
    const found = checkUploadContent({
      bytes: bytes(JPEG, 'private words', '<?php echo 1;'),
      name: 'a.jpg',
    });
    expect(found!.extract).toBe('<?php echo 1;');
    expect(found!.field).toBe('file');
  });

  it('names a program by its file name', () => {
    expect(
      checkUploadContent({ bytes: PROGRAM, name: 'slip.jpg' })
    ).toMatchObject({ extract: 'slip.jpg' });
  });
});

describe('reporting an upload', () => {
  const request = (headers: Record<string, string> = {}): Request =>
    new Request(
      'https://davintrade.app/api/payments/transfer/orders/TO-1234/slip',
      {
        method: 'POST',
        headers: {
          'sec-fetch-site': 'same-origin',
          'x-vercel-forwarded-for': '203.0.113.7',
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/141.0',
          ...headers,
        },
      }
    );

  const php = text('<?php echo 1;');
  const report = (over: Partial<Parameters<typeof reportUpload>[0]> = {}) =>
    reportUpload({
      userId: 'user-1',
      role: 'USER',
      request: request(),
      file: { bytes: php, name: 'slip.jpg', type: 'image/jpeg' },
      ...over,
    });

  const afterResponse = async (): Promise<void> => {
    for (const [task] of mockAfter.mock.calls) await task();
  };

  beforeEach(() => jest.clearAllMocks());

  it('is published after the response', async () => {
    report();
    expect(mockEmit).not.toHaveBeenCalled();
    await afterResponse();

    expect(mockEmit).toHaveBeenCalledTimes(1);
    const [draft] = mockEmit.mock.calls[0]!;
    expect(draft).toMatchObject({
      ruleId: 'UB-UPL-001',
      actorId: 'user-1',
      attributable: true,
      ctx: {
        method: 'POST',
        route: '/api/payments/transfer/orders/[param]/slip',
      },
      net: { ip: '203.0.113.7' },
      device: { os: 'windows', browser: 'chrome' },
      evidence: {
        field: 'file',
        matchClass: 'upload.script',
        excerpt: '<?php echo 1;',
        valueSha256: createHash('sha256').update(php).digest('hex'),
      },
    });
    expect(
      parseUbSignalEnvelope({
        v: 1,
        id: '01J9Z3X5Q8V7M2K4N6P8R0T1WY',
        ts: '2026-12-31T00:00:00.000Z',
        src: 'web-api',
        ruleId: draft.ruleId,
        userId: draft.actorId,
        attributable: draft.attributable,
        authKind: 'cookie',
        ctx: draft.ctx,
        net: draft.net,
        device: draft.device,
        evidence: draft.evidence,
      }).success
    ).toBe(true);
  });

  it('charges nobody for a request from another site', async () => {
    report({ request: request({ 'sec-fetch-site': 'cross-site' }) });
    await afterResponse();
    expect(mockEmit.mock.calls[0]![0]).toMatchObject({ attributable: false });
  });

  it.each([
    ['an administrator', { role: 'ADMIN' }],
    [
      'an ordinary file',
      { file: { bytes: bytes(JPEG), name: 'a.jpg', type: 'image/jpeg' } },
    ],
  ])('publishes nothing for %s', async (_name, over) => {
    report(over);
    await afterResponse();
    expect(mockEmit).not.toHaveBeenCalled();
  });

  it('never throws, even with nowhere to leave the work', () => {
    mockAfter.mockImplementationOnce(() => {
      throw new Error('outside a request');
    });
    expect(() => report()).not.toThrow();
  });
});
