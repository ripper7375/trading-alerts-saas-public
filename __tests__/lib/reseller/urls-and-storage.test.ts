/**
 * @jest-environment node
 */

/**
 * Reseller Milestone 3 helpers: https-only URLs, the davintrade.app tracking link, the CSV
 * sanitizer, and the prefix-enforcing R2 wrapper (key rules, `checkPdf`, signed attachment).
 */

const putPrivateObject = jest.fn();
const getSignedObjectUrl = jest.fn();
const deleteObject = jest.fn();
jest.mock('@/lib/storage/r2', () => ({
  putPrivateObject: (...a: unknown[]) => putPrivateObject(...a),
  getSignedObjectUrl: (...a: unknown[]) => getSignedObjectUrl(...a),
  deleteObject: (...a: unknown[]) => deleteObject(...a),
}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
jest.mock('server-only', () => ({}));

import {
  UTM_HOST,
  buildUtmUrl,
  csvCell,
  isDavintradeUtmUrl,
  parseHttpsUrl,
  toCsv,
  parsePublishedPost,
} from '@/lib/reseller/urls';
import {
  MAX_PDF_BYTES,
  RESELLER_PREFIXES,
  ResellerStorageKeyError,
  assertKeyUnderPrefix,
  checkPdf,
  contractKey,
  deleteResellerObject,
  putResellerObject,
  signResellerObject,
  slipKey,
  taxDocKey,
} from '@/lib/reseller/storage';

beforeEach(() => jest.clearAllMocks());

describe('parseHttpsUrl', () => {
  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>1</script>',
    'http://example.com/x',
    'file:///etc/passwd',
    'ftp://example.com',
    '//example.com',
    'https://user:pw@example.com/',
    'https://localhost/',
    'https://exa mple.com/',
    'https://example.com/\u0000',
    '',
    '   ',
  ])('refuses %j', (raw) => {
    expect(parseHttpsUrl(raw)).toBeNull();
  });

  it('refuses non-strings and absurd lengths', () => {
    expect(parseHttpsUrl(null)).toBeNull();
    expect(parseHttpsUrl(42)).toBeNull();
    expect(parseHttpsUrl(`https://example.com/${'a'.repeat(2100)}`)).toBeNull();
  });

  it('accepts and normalizes an https URL', () => {
    expect(parseHttpsUrl(' https://www.tiktok.com/@creator ')).toBe(
      'https://www.tiktok.com/@creator'
    );
  });
});

describe('tracking link', () => {
  it('builds a davintrade.app link carrying the handle (Clause 6.1)', () => {
    const url = buildUtmUrl('TON');
    expect(UTM_HOST).toBe('davintrade.app');
    expect(url).toBe(
      'https://davintrade.app/?utm_source=ton&utm_medium=reseller&utm_campaign=bio'
    );
    expect(isDavintradeUtmUrl(url)).toBe(true);
  });

  it.each([
    'https://davintrade.app.evil.com/',
    'https://evil.com/?u=davintrade.app',
    'https://notdavintrade.app/',
    'http://davintrade.app/',
    'https://davintrade.app@evil.com/',
    'javascript:davintrade.app',
    // the information site is not where a tracking link goes
    'https://davintrade.com/',
  ])('rejects %s', (raw) => {
    expect(isDavintradeUtmUrl(raw)).toBe(false);
  });
});

describe('CSV', () => {
  it('defuses formula injection with the shared sanitizer', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(null)).toBe('');
  });

  it('writes CRLF rows with a trailing CRLF', () => {
    expect(toCsv(['a', 'b'], [[1, '=x']])).toBe("a,b\r\n1,'=x\r\n");
  });
});

describe('assertKeyUnderPrefix', () => {
  const ok = 'reseller-slips/RS23456789AB/0123456789abcdef.png';

  it('accepts a plain key under its prefix', () => {
    expect(() =>
      assertKeyUnderPrefix(ok, RESELLER_PREFIXES.slips)
    ).not.toThrow();
  });

  it.each([
    ['another prefix', 'transfer-slips/x/y.png'],
    ['a sibling prefix', 'reseller-slips-evil/x.png'],
    ['traversal', 'reseller-slips/../transfer-slips/x.png'],
    ['an empty segment', 'reseller-slips//x.png'],
    ['a trailing slash', 'reseller-slips/x/'],
    ['a leading slash', '/reseller-slips/x.png'],
    ['a space', 'reseller-slips/x y.png'],
    ['a query', 'reseller-slips/x.png?a=1'],
    ['not a string', 42],
  ])('refuses %s', (_label, key) => {
    expect(() => assertKeyUnderPrefix(key, RESELLER_PREFIXES.slips)).toThrow(
      ResellerStorageKeyError
    );
  });

  it('refuses a slip key under the contracts prefix and vice versa', () => {
    expect(() =>
      assertKeyUnderPrefix(ok, RESELLER_PREFIXES.contracts)
    ).toThrow();
  });
});

describe('checkPdf', () => {
  const pdf = (n: number) => {
    const b = new Uint8Array(n);
    b.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
    return b;
  };

  it('accepts %PDF- up to 4 MB', () => {
    expect(checkPdf(pdf(100))).toEqual({
      ok: true,
      contentType: 'application/pdf',
      extension: 'pdf',
    });
    expect(checkPdf(pdf(MAX_PDF_BYTES)).ok).toBe(true);
  });

  it('refuses an oversize file, a non-PDF and a truncated header', () => {
    expect(checkPdf(pdf(MAX_PDF_BYTES + 1))).toEqual({
      ok: false,
      reason: 'TOO_LARGE',
    });
    expect(checkPdf(new TextEncoder().encode('<html>'))).toEqual({
      ok: false,
      reason: 'NOT_A_PDF',
    });
    expect(checkPdf(new Uint8Array([0x25, 0x50]))).toEqual({
      ok: false,
      reason: 'NOT_A_PDF',
    });
    // an image renamed .pdf is still not a PDF
    expect(checkPdf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0])).ok).toBe(
      false
    );
  });
});

describe('key layouts', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  it('builds keys under their own prefix and they pass the assertion', () => {
    const keys: Array<
      [string, (typeof RESELLER_PREFIXES)[keyof typeof RESELLER_PREFIXES]]
    > = [
      [slipKey('RS23456789AB', bytes, 'png'), RESELLER_PREFIXES.slips],
      [contractKey('con1', bytes), RESELLER_PREFIXES.contracts],
      [taxDocKey('res1', bytes), RESELLER_PREFIXES.taxDocs],
    ];
    for (const [key, prefix] of keys) {
      expect(key.startsWith(prefix)).toBe(true);
      expect(() => assertKeyUnderPrefix(key, prefix)).not.toThrow();
    }
    expect(contractKey('con1', bytes)).toMatch(
      /^reseller-contracts\/con1\/[0-9a-f]{16}\.pdf$/
    );
  });
});

describe('guarded R2 calls', () => {
  it('asserts the prefix BEFORE every call to r2', async () => {
    await expect(
      signResellerObject({
        key: 'transfer-slips/a.png',
        prefix: RESELLER_PREFIXES.slips,
      })
    ).rejects.toBeInstanceOf(ResellerStorageKeyError);
    await expect(
      deleteResellerObject({ key: '../x', prefix: RESELLER_PREFIXES.slips })
    ).rejects.toBeInstanceOf(ResellerStorageKeyError);
    await expect(
      putResellerObject({
        key: 'user-uploads/x.pdf',
        prefix: RESELLER_PREFIXES.contracts,
        body: new Uint8Array(1),
        contentType: 'application/pdf',
      })
    ).rejects.toBeInstanceOf(ResellerStorageKeyError);
    expect(getSignedObjectUrl).not.toHaveBeenCalled();
    expect(deleteObject).not.toHaveBeenCalled();
    expect(putPrivateObject).not.toHaveBeenCalled();
  });

  it('signs a PDF as an attachment and an image plainly', async () => {
    getSignedObjectUrl.mockResolvedValue('https://signed');
    await signResellerObject({
      key: 'reseller-contracts/c/0123456789abcdef.pdf',
      prefix: RESELLER_PREFIXES.contracts,
      attachmentFilename: 'DT-RSL-2026-0001.pdf',
    });
    expect(getSignedObjectUrl).toHaveBeenLastCalledWith(
      'reseller-contracts/c/0123456789abcdef.pdf',
      { attachmentFilename: 'DT-RSL-2026-0001.pdf' }
    );
    await signResellerObject({
      key: 'reseller-slips/R/0123456789abcdef.png',
      prefix: RESELLER_PREFIXES.slips,
    });
    expect(getSignedObjectUrl).toHaveBeenLastCalledWith(
      'reseller-slips/R/0123456789abcdef.png',
      {}
    );
  });
});

describe('parsePublishedPost', () => {
  const idOf = (platform: string, url: string): string => {
    const post = parsePublishedPost(platform, url);
    return post.ok ? post.canonicalPostId : post.reason;
  };

  it.each([
    [
      'TIKTOK',
      'https://www.tiktok.com/@a/video/7301234567890123456',
      '7301234567890123456',
    ],
    [
      'TIKTOK',
      'https://tiktok.com/@a/video/7301234567890123456/?is_from_webapp=1',
      '7301234567890123456',
    ],
    [
      'INSTAGRAM_REELS',
      'https://www.instagram.com/reel/C9aBc_d-Ef1/',
      'C9aBc_d-Ef1',
    ],
    [
      'INSTAGRAM_REELS',
      'https://instagram.com/creator/reels/C9aBc_d-Ef1?igsh=x',
      'C9aBc_d-Ef1',
    ],
    ['INSTAGRAM_REELS', 'https://instagram.com/p/C9aBc_d-Ef1/', 'C9aBc_d-Ef1'],
    [
      'FACEBOOK_REELS',
      'https://www.facebook.com/reel/123456789012',
      '123456789012',
    ],
    [
      'FACEBOOK_REELS',
      'https://web.facebook.com/page/videos/a-title/123456789012/',
      '123456789012',
    ],
    [
      'FACEBOOK_REELS',
      'https://m.facebook.com/watch/?v=123456789012',
      '123456789012',
    ],
    ['YOUTUBE_SHORTS', 'https://youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    [
      'YOUTUBE_SHORTS',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=3',
      'dQw4w9WgXcQ',
    ],
    ['YOUTUBE_SHORTS', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    [
      'X',
      'https://x.com/someone/status/1234567890123456789',
      '1234567890123456789',
    ],
    [
      'X',
      'https://mobile.twitter.com/i/web/status/1234567890123456789',
      '1234567890123456789',
    ],
  ])('reads the post id of a %s link: %s', (platform, url, id) => {
    expect(idOf(platform, url)).toBe(id);
  });

  it.each([
    ['TIKTOK', 'https://vm.tiktok.com/ZMabc123/'],
    ['TIKTOK', 'https://vt.tiktok.com/ZSabc123/'],
    ['TIKTOK', 'https://www.tiktok.com/t/ZTabc123/'],
    ['INSTAGRAM_REELS', 'https://instagram.com/share/reel/BAabc123def'],
    ['INSTAGRAM_REELS', 'https://instagram.com/creator/'],
    ['FACEBOOK_REELS', 'https://fb.watch/abcDEF123/'],
    ['FACEBOOK_REELS', 'https://facebook.com/share/r/abcDEF123/'],
    ['YOUTUBE_SHORTS', 'https://youtube.com/@creator'],
    ['X', 'https://x.com/someone'],
  ])('refuses a %s link without a post id: %s', (platform, url) => {
    expect(idOf(platform, url)).toBe('NO_POST_ID');
  });

  it.each([
    ['TIKTOK', 'https://instagram.com/reel/C9aBc_d-Ef1/'],
    ['TIKTOK', 'https://tiktok.com.evil.example/@a/video/1'],
    ['YOUTUBE_SHORTS', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ'],
    ['X', 'http://x.com/a/status/1'],
    ['SNAPCHAT', 'https://snapchat.com/spotlight/1'],
  ])('refuses a %s link on a host that is not allowed: %s', (platform, url) => {
    expect(idOf(platform, url)).toBe('HOST_NOT_ALLOWED');
  });
});
