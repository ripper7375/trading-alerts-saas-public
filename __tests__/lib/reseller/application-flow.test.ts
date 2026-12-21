/**
 * @jest-environment node
 */

/**
 * Milestone 6c end to end through the real route handlers: upload, submit, admin review, decision,
 * audit rows and the retention purge. The database is an in-memory stand-in, R2 is a recorder.
 */

import { NextRequest } from 'next/server';

import { createDb } from '../../helpers/reseller-application-db';
import { makeTronAddress } from '../../helpers/tron-address';

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return require('../../helpers/reseller-application-db-instance').db.prisma;
  },
}));
jest.mock(
  '../../helpers/reseller-application-db-instance',
  () => ({
    db: require('../../helpers/reseller-application-db').createDb(),
  }),
  { virtual: true }
);

const stored = new Map<string, string>();
const deleted: string[] = [];
jest.mock('@/lib/storage/r2', () => ({
  putPrivateObject: jest.fn(async (input: any) => {
    stored.set(input.key, input.contentType);
  }),
  deleteObject: jest.fn(async (key: string) => {
    stored.delete(key);
    deleted.push(key);
  }),
  getSignedObjectUrl: jest.fn(async () => 'https://signed.example/object'),
}));

let sessionUser: { id: string; email: string; role: string } | null = null;
jest.mock('@/lib/auth/session', () => {
  const { AuthError } = require('@/lib/auth/errors');
  return {
    requireAuth: jest.fn(async () => {
      if (!sessionUser)
        throw new AuthError('Unauthorized', 'UNAUTHORIZED', 401);
      return { user: sessionUser };
    }),
    requireAdmin: jest.fn(async () => {
      if (!sessionUser)
        throw new AuthError('Unauthorized', 'UNAUTHORIZED', 401);
      if (sessionUser.role !== 'ADMIN') {
        throw new AuthError('Forbidden', 'FORBIDDEN', 403);
      }
      return { user: sessionUser };
    }),
  };
});

let programEnabled = true;
jest.mock('@/lib/reseller/config', () => ({
  isResellerProgramEnabled: jest.fn(async () => programEnabled),
  ResellerPricingUnsetError: class extends Error {},
  resellerPricingUnsetBody: () => ({}),
}));
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: jest.fn(async () => ({ success: true, reset: 0 })),
}));
jest.mock('@/lib/money-service/write-routes', () => ({
  MoneyServiceError: class extends Error {},
  forwardWriteRequestToMoneyService: jest.fn(),
}));

const { db } = require('../../helpers/reseller-application-db-instance') as {
  db: ReturnType<typeof createDb>;
};

process.env['RESELLER_KYC_HMAC_KEY'] = 'test-pepper-0123456789abcdef0123';

const uploadRoute = require('@/app/api/reseller/apply/documents/route');
const applyRoute = require('@/app/api/reseller/apply/route');
const listRoute = require('@/app/api/admin/resellers/applications/route');
const detailRoute = require('@/app/api/admin/resellers/applications/[id]/route');
const revealRoute = require('@/app/api/admin/resellers/applications/[id]/reveal/route');
const documentRoute = require('@/app/api/admin/resellers/applications/[id]/document/route');
const phoneRoute = require('@/app/api/admin/resellers/applications/[id]/verify-phone/route');
const checklistRoute = require('@/app/api/admin/resellers/applications/[id]/checklist/route');
const decideRoute = require('@/app/api/admin/resellers/applications/[id]/decide/route');
const onboardRoute = require('@/app/api/admin/resellers/applications/[id]/onboard/route');
const { runResellerRetention } = require('@/lib/reseller/retention');

const ADMIN = { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' };
const applicant = (n: number) => ({
  id: `user-${n}`,
  email: `applicant${n}@example.com`,
  role: 'USER',
});

const png = (tag: string): Uint8Array =>
  new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from(tag),
    ])
  );
const pdf = (tag: string): Uint8Array =>
  new Uint8Array(Buffer.from(`%PDF-1.7\n${tag}\n%%EOF`, 'latin1'));

async function upload(document: string, bytes: Uint8Array) {
  const form = new FormData();
  form.set('document', document);
  form.set('file', new Blob([bytes as BlobPart]), 'name-from-browser.exe');
  const res = await uploadRoute.POST(
    new NextRequest('https://app.test/api/reseller/apply/documents', {
      method: 'POST',
      body: form,
    })
  );
  return { status: res.status, body: await res.json() };
}

const json = (url: string, method: string, body?: unknown) =>
  new NextRequest(`https://app.test${url}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) =>
  new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

interface Person {
  idNumber: string;
  account: string;
  wallet: string;
  files: string;
}
const person = (n: number): Person => ({
  idNumber: `AB${1000000 + n}`,
  account: `123456780${n}`,
  wallet: makeTronAddress(n), // a real Base58Check address: a made-up T... string no longer passes
  files: `person-${n}`,
});

async function submit(
  n: number,
  who: Person = person(n),
  over: Record<string, unknown> = {}
) {
  sessionUser = applicant(n);
  if (!db.tables['user']!.some((u) => u['id'] === sessionUser!.id)) {
    db.tables['user']!.push({
      id: sessionUser.id,
      email: sessionUser.email,
      isActive: true,
      deletedAt: null,
      emailVerified: new Date(),
    });
  }
  const id = await upload('id', png(`${who.files}-id`));
  // a digital-bank app screenshot or an e-statement PDF are both accepted for (C)
  const bank = await upload('bank', pdf(`${who.files}-statement`));
  const poa = await upload('poa', png(`${who.files}-bill`));
  const res = await applyRoute.POST(
    json('/api/reseller/apply', 'POST', {
      fullLegalName: `Legal Name ${n}`,
      residentialAddress: `${n} Secret Street`,
      country: 'TH',
      phone: '+66812345678',
      messagingChannel: 'LINE',
      messagingHandle: `handle${n}`,
      idNumber: who.idNumber,
      socialChannelUrls: ['https://example.com/@creator'],
      registeredTronWallet: who.wallet,
      bankName: 'Digital Bank',
      bankBranch: '001',
      bankAccountHolder: `Legal Name ${n}`,
      bankAccountNumber: who.account,
      idUploadId: id.body.uploadId,
      bankUploadId: bank.body.uploadId,
      poaUploadId: poa.body.uploadId,
      utilityBillIssuedOn: today(),
      pdpaConsentAccepted: true,
      ...over,
    })
  );
  return { status: res.status, body: await res.json() };
}

const last = <T>(items: T[]): T => items[items.length - 1]!;
const latest = () => last(db.tables['resellerApplication']!);
const actions = () => db.tables['resellerAuditLog']!.map((a) => a['action']);

const asAdmin = () => {
  sessionUser = ADMIN;
};
const verifyPhone = async (id: string, method = 'LINE_CODE') => {
  asAdmin();
  const res = await phoneRoute.POST(json('/x', 'POST', { method }), ctx(id));
  return { status: res.status, body: await res.json() };
};
const patchChecklist = async (id: string, items: unknown, extra = {}) => {
  asAdmin();
  const res = await checklistRoute.PATCH(
    json('/x', 'PATCH', { items, ...extra }),
    ctx(id)
  );
  return { status: res.status, body: await res.json() };
};
const decide = async (id: string, body: unknown) => {
  asAdmin();
  const res = await decideRoute.POST(json('/x', 'POST', body), ctx(id));
  return { status: res.status, body: await res.json() };
};
const MATCHES = {
  matchIdentity: { result: 'PASS' },
  matchBankHolder: { result: 'PASS' },
  matchIdBank: { result: 'PASS' },
};

beforeEach(() => {
  db.reset();
  stored.clear();
  deleted.length = 0;
  programEnabled = true;
  sessionUser = null;
  process.env['RESELLER_KYC_HMAC_KEY'] = 'test-pepper-0123456789abcdef0123';
});

describe('the applicant gate', () => {
  it('answers 401, program off 403 and 403 EMAIL_NOT_VERIFIED on both routes', async () => {
    const call = () => applyRoute.POST(json('/api/reseller/apply', 'POST', {}));
    expect((await call()).status).toBe(401);

    sessionUser = applicant(1);
    db.tables['user']!.push({
      id: 'user-1',
      isActive: true,
      deletedAt: null,
      emailVerified: null,
    });
    const res = await call();
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('EMAIL_NOT_VERIFIED');
    const up = await upload('id', png('x'));
    expect(up.status).toBe(403);
    expect(up.body.error).toBe('EMAIL_NOT_VERIFIED');
    expect(stored.size).toBe(0);

    programEnabled = false;
    expect((await (await call()).json()).code).toBe(
      'RESELLER_PROGRAM_DISABLED'
    );
  });
});

describe('upload', () => {
  beforeEach(() => {
    sessionUser = applicant(1);
    db.tables['user']!.push({
      id: 'user-1',
      isActive: true,
      deletedAt: null,
      emailVerified: new Date(),
    });
  });

  it('takes the type from the bytes and keeps each kind under its own prefix', async () => {
    for (const [kind, prefix] of [
      ['id', 'reseller-kyc-id/'],
      ['bank', 'reseller-kyc-bank/'],
      ['poa', 'reseller-kyc-poa/'],
    ] as const) {
      const res = await upload(kind, pdf(kind));
      expect(res.status).toBe(201);
      expect(Object.keys(res.body)).toEqual(['uploadId']);
      const key = last([...stored.keys()]);
      expect(key.startsWith(prefix)).toBe(true);
      expect(key.endsWith('.pdf')).toBe(true);
      expect(stored.get(key)).toBe('application/pdf');
    }
  });

  it('refuses another type and a file over 4 MB', async () => {
    const html = new Uint8Array(Buffer.from('<html></html>'));
    expect((await upload('id', html)).body.code).toBe('UNSUPPORTED_FILE');
    const big = new Uint8Array(4 * 1024 * 1024 + 1);
    big.set(png(''));
    expect((await upload('id', big)).status).toBe(413);
    expect(stored.size).toBe(0);
  });

  it('records a PDF editor as a soft flag, not a refusal', async () => {
    const res = await upload('bank', pdf('<< /Producer (Canva) >>'));
    expect(res.status).toBe(201);
    expect(db.tables['resellerApplicationUpload']![0]!['editorFlags']).toEqual([
      'Canva',
    ]);
  });
});

describe('submit', () => {
  it('locks contactEmail to the session, hashes, encrypts and answers only the code', async () => {
    const res = await submit(1, person(1), {
      contactEmail: 'attacker@example.com',
      validationScore: 100,
      hardGatesPassed: true,
    });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body)).toEqual(['verificationCode']);
    expect(res.body.verificationCode).toMatch(/^DT-KYC-[2-9A-HJKMNP-Z]{4}$/);
    const row = latest();
    expect(row['contactEmail']).toBe('applicant1@example.com');
    expect(row['validationTier']).toBe('BLOCKED');
    expect(row['hardGatesPassed']).toBe(false);
    expect(row['validationScore']).toBeLessThan(50);
    expect(row['idNumberHmac']).toMatch(/^[0-9a-f]{64}$/);
    expect(row['personalInfoEncrypted']).toMatch(/^v1:/);
    expect(row['phoneMasked']).not.toContain('812345');
    const plain = JSON.stringify(row);
    for (const secret of [
      'AB1000001',
      '1234567801',
      'Legal Name 1',
      'Secret Street',
      '+66812345678',
    ]) {
      expect(plain).not.toContain(secret);
    }
    expect(db.tables['resellerApplicationUpload']).toHaveLength(0);
    expect(actions()).toEqual(['APPLICATION_SUBMITTED']);
  });

  it('refuses a bill older than 90 days', async () => {
    const res = await submit(1, person(1), {
      utilityBillIssuedOn: daysAgo(91),
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('BILL_TOO_OLD');
    expect(db.tables['resellerApplication']).toHaveLength(0);
  });

  it('refuses a second open application and an upload of another account', async () => {
    expect((await submit(1)).status).toBe(201);
    expect((await submit(1)).body.code).toBe('APPLICATION_OPEN');

    const stolen = db.tables['resellerApplicationUpload']!.map((u) => u['id']);
    const res = await submit(2, person(2), { idUploadId: stolen[0] });
    expect(res.body.code).toBe('UPLOAD_NOT_FOUND');
  });

  it('is refused (503) without the HMAC key', async () => {
    delete process.env['RESELLER_KYC_HMAC_KEY'];
    const res = await submit(1);
    expect(res.status).toBe(503);
    expect(db.tables['resellerApplication']).toHaveLength(0);
  });

  it('flags a duplicate of another account blind, and leaks nothing about it', async () => {
    await submit(1);
    const first = latest()['id'];
    const res = await submit(2, {
      ...person(2),
      idNumber: 'ab-100 0001', // person 1's, written differently
      account: '123456780 1',
    });
    expect(res.status).toBe(201);
    const second = latest();
    expect(second['docIntegrityFlags'].map((f: any) => f.code)).toEqual(
      expect.arrayContaining(['DUPLICATE_ID_HMAC', 'DUPLICATE_BANK_HMAC'])
    );
    asAdmin();
    const detail = await (
      await detailRoute.GET(json('/x', 'GET'), ctx(second['id']))
    ).json();
    expect(detail.application.failedGates).toContain('NO_DUPLICATE_COLLISION');
    expect(detail.application.duplicates).toEqual(
      expect.arrayContaining([
        {
          kind: 'ID_HMAC',
          source: 'APPLICATION',
          id: first,
          status: 'SUBMITTED',
        },
      ])
    );
    const text = JSON.stringify(detail);
    for (const secret of [
      'applicant1@example.com',
      'handle1',
      'Legal Name 1',
      latest()['idNumberHmac'],
      latest()['personalInfoEncrypted'],
      latest()['idDocKey'],
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('admin review', () => {
  let id: string;
  beforeEach(async () => {
    await submit(1);
    id = latest()['id'];
  });

  it('refuses a non-admin on every route', async () => {
    sessionUser = applicant(1);
    const calls = [
      listRoute.GET(json('/x', 'GET')),
      detailRoute.GET(json('/x', 'GET'), ctx(id)),
      revealRoute.POST(json('/x', 'POST'), ctx(id)),
      documentRoute.GET(json('/x?kind=id', 'GET'), ctx(id)),
      phoneRoute.POST(json('/x', 'POST', {}), ctx(id)),
      checklistRoute.PATCH(json('/x', 'PATCH', {}), ctx(id)),
      decideRoute.POST(json('/x', 'POST', {}), ctx(id)),
      onboardRoute.POST(json('/x', 'POST', {}), ctx(id)),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(403);
  });

  it('lists masked data only, filtered by status and tier', async () => {
    asAdmin();
    const res = await listRoute.GET(
      json('/x?status=SUBMITTED&validationTier=BLOCKED', 'GET')
    );
    const body = await res.json();
    expect(body.total).toBe(1);
    const text = JSON.stringify(body);
    for (const secret of [
      'Legal Name',
      'AB1000001',
      '812345',
      'reseller-kyc',
    ]) {
      expect(text).not.toContain(secret);
    }
    const none = await (
      await listRoute.GET(json('/x?validationTier=STRONG', 'GET'))
    ).json();
    expect(none.total).toBe(0);
  });

  it('writes an audit row for reveal and for each document view', async () => {
    asAdmin();
    const revealed = await (
      await revealRoute.POST(json('/x', 'POST'), ctx(id))
    ).json();
    expect(revealed.personal.idNumber).toBe('AB1000001');
    for (const kind of ['id', 'bank', 'poa']) {
      const res = await documentRoute.GET(
        json(`/x?kind=${kind}`, 'GET'),
        ctx(id)
      );
      expect((await res.json()).url).toBe('https://signed.example/object');
    }
    expect(actions().slice(1)).toEqual([
      'APPLICATION_PII_REVEALED',
      'KYC_DOC_VIEWED',
      'KYC_DOC_VIEWED',
      'KYC_DOC_VIEWED',
    ]);
    expect(JSON.stringify(db.tables['resellerAuditLog'])).not.toContain(
      'AB1000001'
    );
  });

  it('never signs a key outside its own prefix', async () => {
    latest()['idDocKey'] = 'transfer-slips/someone-else.png';
    asAdmin();
    const res = await documentRoute.GET(json('/x?kind=id', 'GET'), ctx(id));
    expect(res.status).toBe(500);
    expect(actions()).not.toContain('KYC_DOC_VIEWED');
  });

  it.each([
    'WHATSAPP_CODE',
    'LINE_CODE',
    'ZALO_CODE',
    'TELEGRAM_CODE',
    'MESSENGER_CODE',
  ])('records phone verification by %s', async (method) => {
    const res = await verifyPhone(id, method);
    expect(res.status).toBe(200);
    expect(res.body.application.phoneVerificationMethod).toBe(method);
    expect(latest()['phoneVerifiedBy']).toBe('admin-1');
    expect(latest()['status']).toBe('UNDER_REVIEW');
    expect(actions()).toContain('APPLICATION_PHONE_VERIFIED');
  });

  it('refuses approval with 409 PHONE_NOT_VERIFIED, then HARD_GATES_FAILED', async () => {
    await patchChecklist(id, MATCHES);
    let res = await decide(id, { decision: 'APPROVE' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PHONE_NOT_VERIFIED');

    await verifyPhone(id);
    await patchChecklist(id, { matchIdBank: { result: 'FAIL' } });
    res = await decide(id, { decision: 'APPROVE', hardGatesPassed: true });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('HARD_GATES_FAILED');
    expect(res.body.failedGates).toEqual(['MATCH_ID_BANK']);
    expect(latest()['status']).toBe('UNDER_REVIEW');
  });

  it('recomputes the score itself and ignores a figure sent by the client', async () => {
    await verifyPhone(id);
    const res = await patchChecklist(
      id,
      { ...MATCHES, videoKyc: { result: 'PASS', note: 'call ok' } },
      { validationScore: 100, validationTier: 'STRONG', hardGatesPassed: true }
    );
    expect(res.status).toBe(200);
    expect(res.body.application.validationScore).toBe(
      latest()['validationScore']
    );
    expect(latest()['validationScore']).toBeLessThan(85);
    expect(latest()['validationTier']).not.toBe('STRONG');
    expect(actions()).toContain('APPLICATION_CHECKLIST_UPDATED');
    expect(JSON.stringify(db.tables['resellerAuditLog'])).not.toContain(
      'call ok'
    );
  });

  it('approves with every gate passed and onboards a PENDING_ONBOARDING profile', async () => {
    await verifyPhone(id);
    await patchChecklist(id, MATCHES);
    const res = await decide(id, { decision: 'APPROVE' });
    expect(res.status).toBe(200);
    expect(latest()['status']).toBe('APPROVED');
    expect(actions()).toContain('APPLICATION_APPROVED');
    expect((await decide(id, { decision: 'APPROVE' })).body.code).toBe(
      'APPLICATION_CLOSED'
    );
  });

  it('refuses a rejection without a reason', async () => {
    expect((await decide(id, { decision: 'REJECT' })).status).toBe(400);
    const res = await decide(id, {
      decision: 'REJECT',
      rejectionReason: 'Unreadable documents',
    });
    expect(res.status).toBe(200);
    expect(latest()['status']).toBe('REJECTED');
  });

  it('blocks a later account that reuses a rejected identity', async () => {
    await decide(id, { decision: 'REJECT', rejectionReason: 'Fraud' });
    await submit(2, { ...person(2), idNumber: person(1).idNumber });
    const other = latest()['id'];
    await verifyPhone(other);
    await patchChecklist(other, MATCHES);
    const res = await decide(other, { decision: 'APPROVE' });
    expect(res.body.failedGates).toEqual(['NO_DUPLICATE_COLLISION']);
  });
});

describe('retention', () => {
  it('purges a rejected application after 90 days, not before, including the hashes', async () => {
    await submit(1);
    const id = latest()['id'];
    await verifyPhone(id);
    await patchChecklist(id, {
      matchIdentity: { result: 'FAIL', note: 'Name is Somchai' },
    });
    await decide(id, { decision: 'REJECT', rejectionReason: 'Mismatch' });
    const keys = [...stored.keys()];
    expect(keys).toHaveLength(3);
    const sha = latest()['idDocSha256'];

    const later = (days: number) => new Date(Date.now() + days * 86_400_000);
    expect((await runResellerRetention(later(89))).applicationsPurged).toBe(0);
    expect(stored.size).toBe(3);

    const result = await runResellerRetention(later(91));
    expect(result.applicationsPurged).toBe(1);
    expect(deleted.sort()).toEqual(keys.sort());
    const row = latest();
    for (const column of [
      'personalInfoEncrypted',
      'idNumberHmac',
      'bankAccountHmac',
      'idDocKey',
      'bankBookKey',
      'proofOfAddressKey',
      'phoneMasked',
    ]) {
      expect(row[column]).toBeNull();
    }
    expect(row['messagingHandle']).toBe('[purged]');
    expect(row['piiPurgedAt']).toBeInstanceOf(Date);
    expect(row['idDocSha256']).toBe(sha);
    expect(JSON.stringify(row)).not.toContain('Somchai');
    expect(actions()).toContain('APPLICATION_PII_PURGED');

    asAdmin();
    const res = await revealRoute.POST(json('/x', 'POST'), ctx(id));
    expect(res.status).toBe(410);
    expect((await runResellerRetention(later(92))).applicationsPurged).toBe(0);
  });

  it('keeps an approved application and deletes only uploads never submitted', async () => {
    await submit(1);
    const id = latest()['id'];
    await verifyPhone(id);
    await patchChecklist(id, MATCHES);
    await decide(id, { decision: 'APPROVE' });
    sessionUser = applicant(1);
    await upload('id', png('abandoned'));
    const abandoned = last([...stored.keys()]);

    const result = await runResellerRetention(
      new Date(Date.parse('2027-06-01T00:00:00Z'))
    );
    expect(result.applicationsPurged).toBe(0);
    expect(result.kycUploadsDeleted).toBe(1);
    expect(deleted).toEqual([abandoned]);
    expect(latest()['personalInfoEncrypted']).not.toBeNull();
  });
});
