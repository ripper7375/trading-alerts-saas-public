/**
 * @jest-environment node
 */

/**
 * The reseller evidence store (View Bonus v2 M2). Presigning is local, so these run the real AWS
 * SDK and read the URL it produces: no empty-body checksum, `content-type` and `if-none-match`
 * signed, the exact host the CSP allows, per-call TTLs, and no fallback to the chart bucket.
 */

jest.mock('server-only', () => ({}));

const ACCOUNT = '0123456789abcdef0123456789abcdef';
const ENV = {
  R2_ACCOUNT_ID: ACCOUNT,
  R2_ACCESS_KEY_ID: 'chart-key',
  R2_SECRET_ACCESS_KEY: 'chart-secret',
  R2_BUCKET: 'davintrade-renders',
  R2_RESELLER_BUCKET: 'reseller-evidence',
  R2_RESELLER_ACCESS_KEY_ID: 'evidence-key',
  R2_RESELLER_SECRET_ACCESS_KEY: 'evidence-secret',
};
const saved = { ...process.env };

const load = async () => {
  jest.resetModules();
  return import('@/lib/storage/r2');
};

beforeEach(() => {
  process.env = { ...saved, ...ENV };
});
afterAll(() => {
  process.env = saved;
});

const upload = {
  key: 'reseller-evidence/vid-1/abc.mp4',
  contentType: 'video/mp4',
  contentLength: 1_234_567,
  expiresInSeconds: 300,
};

describe('getSignedEvidenceUploadUrl', () => {
  it('carries NO checksum of an empty body', async () => {
    const { getSignedEvidenceUploadUrl } = await load();
    const url = new URL(await getSignedEvidenceUploadUrl(upload));
    const names = [...url.searchParams.keys()].map((n) => n.toLowerCase());

    expect(names.filter((n) => n.includes('checksum'))).toEqual([]);
    expect(url.toString()).not.toContain('AAAAAA');
  });

  it('signs content-type, if-none-match and the exact length, for 5 minutes', async () => {
    const { getSignedEvidenceUploadUrl } = await load();
    const url = new URL(await getSignedEvidenceUploadUrl(upload));
    const signed = (url.searchParams.get('X-Amz-SignedHeaders') ?? '').split(
      ';'
    );

    expect(signed).toEqual(
      expect.arrayContaining([
        'content-length',
        'content-type',
        'host',
        'if-none-match',
      ])
    );
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
  });

  it('goes to the evidence bucket with the evidence token, on the host the CSP allows', async () => {
    const { getSignedEvidenceUploadUrl } = await load();
    const { r2EvidenceOrigin } = await import('@/lib/security/csp');
    const url = new URL(await getSignedEvidenceUploadUrl(upload));

    expect(url.origin).toBe(r2EvidenceOrigin());
    expect(url.pathname).toBe('/reseller-evidence/vid-1/abc.mp4');
    expect(url.searchParams.get('X-Amz-Credential')).toContain('evidence-key');
    expect(url.toString()).not.toContain('davintrade-renders');
  });
});

describe('getSignedObjectUrl', () => {
  it('keeps the chart store at 60 seconds and takes a per-call TTL for evidence', async () => {
    const { getSignedObjectUrl } = await load();
    const chart = new URL(await getSignedObjectUrl('reseller-slips/a.png'));
    expect(chart.searchParams.get('X-Amz-Expires')).toBe('60');
    expect(chart.hostname).toContain('davintrade-renders.');

    const video = new URL(
      await getSignedObjectUrl('reseller-evidence/v/a.mp4', {
        store: 'evidence',
        expiresInSeconds: 600,
      })
    );
    expect(video.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(video.hostname).toContain('reseller-evidence.');
  });
});

describe('the evidence store fails closed', () => {
  it.each([
    ['no evidence bucket', { R2_RESELLER_BUCKET: '' }],
    ['no evidence key', { R2_RESELLER_ACCESS_KEY_ID: '' }],
    ['no evidence secret', { R2_RESELLER_SECRET_ACCESS_KEY: '' }],
    ['the chart bucket', { R2_RESELLER_BUCKET: 'davintrade-renders' }],
    ['the chart token', { R2_RESELLER_ACCESS_KEY_ID: 'chart-key' }],
  ])(
    'with %s: every evidence call throws, nothing falls back',
    async (_n, over) => {
      process.env = { ...saved, ...ENV, ...over };
      const r2 = await load();

      expect(r2.evidenceStorageConfigured()).toBe(false);
      await expect(r2.getSignedEvidenceUploadUrl(upload)).rejects.toThrow(
        /not configured/
      );
      await expect(
        r2.getSignedObjectUrl('k', { store: 'evidence' })
      ).rejects.toThrow(/not configured/);
      await expect(r2.deleteObject('k', { store: 'evidence' })).rejects.toThrow(
        /not configured/
      );
    }
  );

  it('is configured only with all four variables, its own bucket and its own token', async () => {
    const r2 = await load();
    expect(r2.evidenceStorageConfigured()).toBe(true);
  });
});
