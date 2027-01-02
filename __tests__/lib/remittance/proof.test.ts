/**
 * @jest-environment node
 */
/**
 * The web side of a payment proof (Remittance Agent M4b): the upload intent, the checks, the clean
 * copy and the signed ticket. The database and the bucket are stand-ins; inspection and signing are
 * the real ones.
 */
import jwt from 'jsonwebtoken';

import { MoneyServiceError } from '@/lib/money-service/client';
import {
  commitProof,
  createUploadIntent,
  ProofError,
} from '@/lib/remittance/proof';

const db = {
  remittanceOrder: { findFirst: jest.fn() },
  remittanceProofUploadIntent: { create: jest.fn(), findFirst: jest.fn() },
};
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return db;
  },
}));

const bucket = new Map<string, Uint8Array>();
const storage = {
  remittanceStorageConfigured: jest.fn(() => true),
  getSignedRemittanceUploadUrl: jest.fn(
    async ({ key }: { key: string }) => `https://r2.example.test/${key}?sig=1`
  ),
  headPrivateObject: jest.fn(async (key: string) => {
    const bytes = bucket.get(key);
    return bytes
      ? { contentLength: bytes.length, contentType: 'image/png' }
      : null;
  }),
  getObjectRange: jest.fn(async (key: string) => bucket.get(key)!),
  putPrivateObject: jest.fn(
    async ({ key, body }: { key: string; body: Uint8Array }) => {
      bucket.set(key, body);
    }
  ),
  deleteObject: jest.fn(async (key: string) => {
    bucket.delete(key);
  }),
};
jest.mock('@/lib/storage/r2', () => ({
  remittanceStorageConfigured: () => storage.remittanceStorageConfigured(),
  getSignedRemittanceUploadUrl: (input: { key: string }) =>
    storage.getSignedRemittanceUploadUrl(input),
  headPrivateObject: (key: string) => storage.headPrivateObject(key),
  getObjectRange: (key: string) => storage.getObjectRange(key),
  putPrivateObject: (input: { key: string; body: Uint8Array }) =>
    storage.putPrivateObject(input),
  deleteObject: (key: string) => storage.deleteObject(key),
}));

const SECRET = 's'.repeat(40);
const NOW = new Date('2027-01-05T10:00:00.000Z');
const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const HOUR = 3_600_000;

const chunk = (type: string, data: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, data, Buffer.alloc(4)]);
};
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.alloc(13)),
  chunk('tEXt', Buffer.from('Software\0GIMP 2.10 SECRET', 'latin1')),
  chunk('IDAT', Buffer.from('pixels')),
  chunk('IEND', Buffer.alloc(0)),
]);

const STAGING = 'remittance-staging/intent-1';

const order = (over: Record<string, unknown> = {}) => ({
  id: 'order-1',
  status: 'WAITING_PAYMENT',
  paymentExpiresAt: minutes(20),
  createdAt: minutes(-10),
  assignedRailAccount: { railCode: 'PROMPTPAY' },
  country: { railRulesJson: {} },
  ...over,
});

const intent = (over: Record<string, unknown> = {}) => ({
  id: 'intent-1',
  orderId: 'order-1',
  uploaderUserId: 'user-1',
  purpose: 'CUSTOMER_PROOF',
  objectKey: STAGING,
  contentType: 'image/png',
  declaredBytes: PNG.length,
  expiresAt: minutes(8),
  consumedAt: null,
  ...over,
});

const body = (over: Record<string, unknown> = {}) => ({
  intentId: 'intent-1',
  referenceId: ' ab-1234 567 ',
  declaredPaidAt: minutes(-2).toISOString(),
  consent: true,
  ...over,
});

const attach = jest.fn();

const commit = (
  over: Partial<Parameters<typeof commitProof>[0]> = {}
): ReturnType<typeof commitProof> =>
  commitProof({
    userId: 'user-1',
    reference: 'RMT-TH-20270105-ABCD2345',
    purpose: 'CUSTOMER_PROOF',
    body: body(),
    attach,
    now: NOW,
    ...over,
  });

const codeOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof ProofError) return error.code;
    if (error instanceof MoneyServiceError) return `MONEY_${error.status}`;
    throw error;
  }
  return 'OK';
};

beforeEach(() => {
  jest.clearAllMocks();
  process.env.REMITTANCE_TICKET_SECRET = SECRET;
  bucket.clear();
  bucket.set(STAGING, PNG);
  db.remittanceOrder.findFirst.mockResolvedValue(order());
  db.remittanceProofUploadIntent.findFirst.mockResolvedValue(intent());
  db.remittanceProofUploadIntent.create.mockImplementation(
    async ({ data }) => data
  );
  attach.mockResolvedValue({
    reference: 'RMT-TH-20270105-ABCD2345',
    status: 'UNDER_REVIEW',
  });
});

describe('upload intent', () => {
  const create = (request: Record<string, unknown> = {}, now = NOW) =>
    createUploadIntent({
      userId: 'user-1',
      reference: 'RMT-TH-20270105-ABCD2345',
      body: { contentType: 'image/png', byteSize: 1000, ...request },
      now,
    });

  it('opens a single-use ten minute upload into staging', async () => {
    const result = await create();
    const { data } = db.remittanceProofUploadIntent.create.mock.calls[0]![0];
    expect(data).toMatchObject({
      orderId: 'order-1',
      uploaderUserId: 'user-1',
      purpose: 'CUSTOMER_PROOF',
      objectKey: `remittance-staging/${data.id}`,
      contentType: 'image/png',
      declaredBytes: 1000,
      expiresAt: minutes(10),
    });
    expect(result).toMatchObject({
      intentId: data.id,
      purpose: 'CUSTOMER_PROOF',
      headers: { 'Content-Type': 'image/png', 'If-None-Match': '*' },
    });
    expect(storage.getSignedRemittanceUploadUrl).toHaveBeenCalledWith({
      key: data.objectKey,
      contentType: 'image/png',
      contentLength: 1000,
      expiresInSeconds: 600,
    });
  });

  it('asks only for the owner’s order', async () => {
    db.remittanceOrder.findFirst.mockResolvedValue(null);
    expect(await codeOf(create())).toBe('REMITTANCE_ORDER_NOT_FOUND');
    expect(db.remittanceOrder.findFirst.mock.calls[0]![0].where).toEqual({
      reference: 'RMT-TH-20270105-ABCD2345',
      userId: 'user-1',
    });
    expect(db.remittanceProofUploadIntent.create).not.toHaveBeenCalled();
  });

  it.each([
    [{ contentType: 'image/gif' }],
    [{ contentType: 'image/svg+xml' }],
    [{ byteSize: 5_242_881 }],
    [{ byteSize: 0 }],
    [{ byteSize: 10.5 }],
    [{ extra: 1 }],
  ])('refuses %o', async (request) => {
    expect(await codeOf(create(request))).toBe('INVALID_INPUT');
    expect(db.remittanceProofUploadIntent.create).not.toHaveBeenCalled();
  });

  it('is a late proof for an expired order, for 24 hours', async () => {
    db.remittanceOrder.findFirst.mockResolvedValue(
      order({
        status: 'EXPIRED',
        paymentExpiresAt: new Date(NOW.getTime() - 23 * HOUR),
      })
    );
    expect((await create()).purpose).toBe('LATE_PROOF');

    db.remittanceOrder.findFirst.mockResolvedValue(
      order({
        status: 'EXPIRED',
        paymentExpiresAt: new Date(NOW.getTime() - 25 * HOUR),
      })
    );
    expect(await codeOf(create())).toBe('REMITTANCE_PROOF_NOT_ACCEPTED');
  });

  it.each(['UNDER_REVIEW', 'DISPUTED', 'CONFIRMED', 'REJECTED'])(
    'refuses a %s order',
    async (status) => {
      db.remittanceOrder.findFirst.mockResolvedValue(order({ status }));
      expect(await codeOf(create())).toBe('REMITTANCE_PROOF_NOT_ACCEPTED');
    }
  );

  it('opens nothing without the bucket or the ticket secret', async () => {
    storage.remittanceStorageConfigured.mockReturnValueOnce(false);
    expect(await codeOf(create())).toBe('REMITTANCE_PROOF_UNAVAILABLE');
    process.env.REMITTANCE_TICKET_SECRET = 'short';
    expect(await codeOf(create())).toBe('REMITTANCE_PROOF_UNAVAILABLE');
  });
});

describe('committing a proof', () => {
  it('stores a clean copy, signs what it saw, and then drops the staging object', async () => {
    let seen: string[] = [];
    attach.mockImplementation(async () => {
      seen = [...bucket.keys()];
      return { reference: 'r', status: 'UNDER_REVIEW' };
    });
    await expect(commit()).resolves.toMatchObject({ status: 'UNDER_REVIEW' });

    const { key, body: stored } = storage.putPrivateObject.mock.calls[0]![0];
    expect(key).toMatch(
      /^remittance-proofs\/2027-01\/order-1\/[0-9a-f-]{36}\.png$/
    );
    expect(Buffer.from(stored).includes(Buffer.from('SECRET'))).toBe(false);
    // Nothing is removed before money-service has taken the proof.
    expect(seen.sort()).toEqual([key, STAGING].sort());
    expect([...bucket.keys()]).toEqual([key]);

    const claims = jwt.verify(attach.mock.calls[0]![0], SECRET, {
      algorithms: ['HS256'],
      issuer: 'davintrade-web',
      audience: 'money-service:remittance-proof',
      clockTimestamp: Math.floor(Date.now() / 1000),
    }) as jwt.JwtPayload;
    expect(claims).toMatchObject({
      sub: 'user-1',
      userId: 'user-1',
      orderId: 'order-1',
      intentId: 'intent-1',
      objectKey: key,
      mimeType: 'image/png',
      byteSize: stored.length,
      purpose: 'CUSTOMER_PROOF',
      referenceIdRaw: 'ab-1234 567',
      referenceIdNormalized: 'AB1234567',
      declaredPaidAt: minutes(-2).toISOString(),
      consentAt: NOW.toISOString(),
      metadataFlags: {
        softwareTag: 'GIMP 2.10 SECRET',
        editorTag: true,
        declaredBeforeOrder: false,
      },
    });
    expect(claims.sha256Hash).toMatch(/^[0-9a-f]{64}$/);
    expect(claims.exp! - claims.iat!).toBe(300);
  });

  it('flags a payment declared before the order existed', async () => {
    await commit({
      body: body({ declaredPaidAt: minutes(-60).toISOString() }),
    });
    const claims = jwt.decode(attach.mock.calls[0]![0]) as jwt.JwtPayload;
    expect(claims.metadataFlags.declaredBeforeOrder).toBe(true);
  });

  it.each([
    [{ consent: false }, 'INVALID_INPUT'],
    [{ referenceId: '12' }, 'INVALID_INPUT'],
    [{ referenceId: '------' }, 'REMITTANCE_REFERENCE_INVALID'],
    [{ declaredPaidAt: 'yesterday' }, 'INVALID_INPUT'],
    [{ declaredPaidAt: minutes(30).toISOString() }, 'INVALID_INPUT'],
    [{ r2Key: 'x' }, 'INVALID_INPUT'],
  ])('refuses %o before reading the file', async (over, code) => {
    expect(await codeOf(commit({ body: body(over) }))).toBe(code);
    expect(storage.headPrivateObject).not.toHaveBeenCalled();
  });

  it('applies the rail’s own reference pattern', async () => {
    db.remittanceOrder.findFirst.mockResolvedValue(
      order({
        country: {
          railRulesJson: { PROMPTPAY: { referencePattern: '[0-9]{12}' } },
        },
      })
    );
    expect(await codeOf(commit())).toBe('REMITTANCE_REFERENCE_INVALID');
    expect(
      await codeOf(commit({ body: body({ referenceId: '0012-3456-7890' }) }))
    ).toBe('OK');
  });

  it('answers 404 for an intent that is not this order’s and this user’s', async () => {
    db.remittanceProofUploadIntent.findFirst.mockResolvedValue(null);
    expect(await codeOf(commit())).toBe('REMITTANCE_UPLOAD_NOT_FOUND');
    expect(
      db.remittanceProofUploadIntent.findFirst.mock.calls[0]![0].where
    ).toEqual({
      id: 'intent-1',
      orderId: 'order-1',
      uploaderUserId: 'user-1',
    });
  });

  it.each([
    [{ consumedAt: minutes(-1) }, 'REMITTANCE_PROOF_ALREADY_SUBMITTED'],
    [{ expiresAt: minutes(0) }, 'REMITTANCE_UPLOAD_EXPIRED'],
    [{ purpose: 'LATE_PROOF' }, 'REMITTANCE_PROOF_NOT_ACCEPTED'],
  ])('refuses an intent with %o', async (over, code) => {
    db.remittanceProofUploadIntent.findFirst.mockResolvedValue(intent(over));
    expect(await codeOf(commit())).toBe(code);
    expect(attach).not.toHaveBeenCalled();
  });

  it('says so when nothing was uploaded', async () => {
    bucket.clear();
    expect(await codeOf(commit())).toBe('REMITTANCE_PROOF_NOT_UPLOADED');
  });

  it('refuses a file of another size than was signed', async () => {
    bucket.set(STAGING, Buffer.concat([PNG, Buffer.from('x')]));
    expect(await codeOf(commit())).toBe('REMITTANCE_PROOF_TOO_LARGE');
    expect(storage.getObjectRange).not.toHaveBeenCalled();
    expect(bucket.size).toBe(0);
  });

  it.each([
    ['<svg/>', 'REMITTANCE_PROOF_TYPE'],
    ['%PDF-1.7\nnot a document', 'REMITTANCE_PROOF_UNREADABLE'],
    [
      '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /OpenAction << /S /JavaScript >> >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
      'REMITTANCE_PROOF_UNSAFE_PDF',
    ],
  ])('removes a refused upload (%s)', async (text, code) => {
    const bytes = Buffer.from(text, 'latin1');
    bucket.set(STAGING, bytes);
    db.remittanceProofUploadIntent.findFirst.mockResolvedValue(
      intent({ declaredBytes: bytes.length })
    );
    expect(await codeOf(commit())).toBe(code);
    expect(storage.putPrivateObject).not.toHaveBeenCalled();
    expect(attach).not.toHaveBeenCalled();
    expect(bucket.size).toBe(0);
  });

  it('keeps the upload and drops the copy when money-service refuses', async () => {
    attach.mockRejectedValue(
      new MoneyServiceError(409, { error: 'no', code: 'X' } as never)
    );
    expect(await codeOf(commit())).toBe('MONEY_409');
    expect([...bucket.keys()]).toEqual([STAGING]);
  });

  it.each([
    ['a timeout', new MoneyServiceError(504, { error: 'timeout' })],
    ['a lost connection', new TypeError('fetch failed')],
  ])(
    'keeps both after %s: the proof may have been taken',
    async (_n, error) => {
      attach.mockRejectedValue(error);
      await expect(commit()).rejects.toBe(error);
      expect(bucket.size).toBe(2);
    }
  );
});
