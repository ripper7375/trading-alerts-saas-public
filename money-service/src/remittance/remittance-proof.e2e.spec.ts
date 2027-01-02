/**
 * `proof-attached` over real HTTP (Milestone 4b), with the real JwtAuthGuard and
 * RemittanceProofTicketGuard: a signed-in customer who calls money-service directly, without a
 * ticket the web app signed for exactly them, is refused with 403 and nothing is reached.
 */

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hkdfSync, randomUUID } from 'crypto';
import { EncryptJWT, SignJWT } from 'jose';
import request from 'supertest';

import { clearUserActiveCache } from '../auth/user-active.util';
import { PrismaService } from '../prisma/prisma.service';

import { RemittanceOrderController } from './remittance-order.controller';
import { RemittanceOrderService } from './remittance-order.service';
import {
  PROOF_TICKET_AUDIENCE,
  PROOF_TICKET_HEADER,
  PROOF_TICKET_ISSUER,
  type ProofTicketClaims,
} from './remittance-proof-contract';
import { RemittanceProofTicketGuard } from './remittance-proof-ticket.guard';
import { RemittanceProofService } from './remittance-proof.service';

const SESSION_SECRET = 'remittance-proof-session-secret-0123456789';
const TICKET_SECRET = 'remittance-proof-ticket-secret-0123456789';
const REFERENCE = 'RMT-PH-20270105-ABCD2345';

const prisma = {
  user: {
    findUnique: jest.fn(async () => ({
      role: 'USER',
      accountStatus: 'ACTIVE',
      isActive: true,
      deletedAt: null,
      sessionVersion: 0,
      tier: 'FREE',
      twoFactorEnabled: false,
    })),
  },
  userSession: { findUnique: jest.fn(async () => null) },
};
const attach = jest.fn(async () => ({
  reference: REFERENCE,
  status: 'UNDER_REVIEW',
}));

let app: INestApplication;

beforeAll(async () => {
  process.env['NEXTAUTH_SECRET'] = SESSION_SECRET;
  const moduleRef = await Test.createTestingModule({
    controllers: [RemittanceOrderController],
    providers: [
      RemittanceProofTicketGuard,
      { provide: PrismaService, useValue: prisma },
      { provide: RemittanceOrderService, useValue: {} },
      { provide: RemittanceProofService, useValue: { attach } },
    ],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('v1');
  await app.init();
});

afterAll(() => app.close());

beforeEach(() => {
  clearUserActiveCache();
  attach.mockClear();
  process.env['REMITTANCE_TICKET_SECRET'] = TICKET_SECRET;
});

async function bearer(userId: string): Promise<string> {
  const key = new Uint8Array(
    hkdfSync(
      'sha256',
      SESSION_SECRET,
      '',
      'NextAuth.js Generated Encryption Key',
      32
    )
  );
  const token = await new EncryptJWT({
    id: userId,
    email: `${userId}@example.com`,
    tier: 'FREE',
    role: 'USER',
    isAffiliate: false,
    authTime: Math.floor(Date.now() / 1000),
  })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime('1h')
    .encrypt(key);
  return `Bearer ${token}`;
}

const claimsFor = (userId: string): ProofTicketClaims => ({
  orderId: 'order-1',
  userId,
  intentId: randomUUID(),
  objectKey: `remittance-proofs/2027-01/order-1/${randomUUID()}.png`,
  mimeType: 'image/png',
  byteSize: 100,
  sha256Hash: 'a'.repeat(64),
  metadataFlags: {
    softwareTag: null,
    producer: null,
    creator: null,
    editorTag: false,
    declaredBeforeOrder: false,
  },
  purpose: 'CUSTOMER_PROOF',
  referenceIdRaw: 'AB 1234',
  referenceIdNormalized: 'AB1234',
  declaredPaidAt: '2027-01-05T09:00:00.000Z',
  consentAt: '2027-01-05T09:01:00.000Z',
});

interface SignOptions {
  secret?: string;
  audience?: string;
  issuer?: string;
  issuedAt?: number;
  lifetime?: number;
  subject?: string;
}

async function ticket(
  claims: Record<string, unknown>,
  options: SignOptions = {}
): Promise<string> {
  const issuedAt = options.issuedAt ?? Math.floor(Date.now() / 1000);
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(options.issuer ?? PROOF_TICKET_ISSUER)
    .setAudience(options.audience ?? PROOF_TICKET_AUDIENCE)
    .setSubject(options.subject ?? String(claims['userId']))
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + (options.lifetime ?? 300))
    .sign(new TextEncoder().encode(options.secret ?? TICKET_SECRET));
}

const post = (auth: string | null, proofTicket: string | null) => {
  const call = request(app.getHttpServer()).post(
    `/v1/remittance/orders/${REFERENCE}/proof-attached`
  );
  if (auth) call.set('Authorization', auth);
  if (proofTicket !== null) call.set(PROOF_TICKET_HEADER, proofTicket);
  return call.send({});
};

const expectForbidden = async (
  userId: string,
  proofTicket: string | null
): Promise<void> => {
  const response = await post(await bearer(userId), proofTicket);
  expect(response.status).toBe(403);
  expect(response.body.code).toBe('REMITTANCE_PROOF_TICKET_INVALID');
  expect(attach).not.toHaveBeenCalled();
};

describe('a forged proof-attached call', () => {
  it('without a ticket is 403', () => expectForbidden('user-1', null));

  it('with text for a ticket is 403', () =>
    expectForbidden('user-1', 'not.a.ticket'));

  it.each<[string, SignOptions]>([
    ['another secret', { secret: 'x'.repeat(40) }],
    ['another audience', { audience: 'davintrade:ban-appeal' }],
    ['another issuer', { issuer: 'davintrade-2fa' }],
    ['an expired one', { issuedAt: Math.floor(Date.now() / 1000) - 3600 }],
    ['a life over five minutes', { lifetime: 3600 }],
    ['a subject that is not the user', { subject: 'user-2' }],
  ])('signed with %s is 403', async (_name, options) => {
    await expectForbidden(
      'user-1',
      await ticket({ ...claimsFor('user-1') }, options)
    );
  });

  it('with its contents changed after signing is 403', async () => {
    const [header, payload, signature] = (
      await ticket({ ...claimsFor('user-1') })
    ).split('.');
    const edited = {
      ...JSON.parse(Buffer.from(payload!, 'base64url').toString()),
      objectKey: 'remittance-proofs/2027-01/order-9/x.png',
    };
    await expectForbidden(
      'user-1',
      `${header}.${Buffer.from(JSON.stringify(edited)).toString('base64url')}.${signature}`
    );
  });

  it('unsigned (alg none) is 403', async () => {
    const part = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    await expectForbidden(
      'user-1',
      `${part({ alg: 'none' })}.${part({
        ...claimsFor('user-1'),
        iss: PROOF_TICKET_ISSUER,
        aud: PROOF_TICKET_AUDIENCE,
        sub: 'user-1',
        iat: now,
        exp: now + 60,
      })}.`
    );
  });

  it('with a ticket signed for another customer is 403', async () => {
    await expectForbidden('user-2', await ticket({ ...claimsFor('user-1') }));
  });

  it.each([
    'orderId',
    'intentId',
    'objectKey',
    'sha256Hash',
    'referenceIdNormalized',
    'purpose',
  ])('with a ticket that says nothing about %s is 403', async (field) => {
    const claims: Record<string, unknown> = { ...claimsFor('user-1') };
    delete claims[field];
    await expectForbidden('user-1', await ticket(claims));
  });

  it('with a staging object for the stored file is 403', async () => {
    await expectForbidden(
      'user-1',
      await ticket({
        ...claimsFor('user-1'),
        objectKey: 'remittance-staging/abc',
      })
    );
  });

  it('without a session is 401', async () => {
    const response = await post(null, await ticket({ ...claimsFor('user-1') }));
    expect(response.status).toBe(401);
    expect(attach).not.toHaveBeenCalled();
  });
});

describe('a genuine proof-attached call', () => {
  it('passes the signed claims and the signed-in user to the service', async () => {
    const claims = claimsFor('user-1');
    const response = await post(
      await bearer('user-1'),
      await ticket({ ...claims })
    );
    expect(response.status).toBe(200);
    expect(attach).toHaveBeenCalledWith(
      'user-1',
      REFERENCE,
      expect.objectContaining(claims)
    );
  });

  it.each([undefined, 'short'])(
    'is 503 when the ticket secret is %s',
    async (secret) => {
      const signed = await ticket({ ...claimsFor('user-1') });
      if (secret === undefined) delete process.env['REMITTANCE_TICKET_SECRET'];
      else process.env['REMITTANCE_TICKET_SECRET'] = secret;
      const response = await post(await bearer('user-1'), signed);
      expect(response.status).toBe(503);
      expect(attach).not.toHaveBeenCalled();
    }
  );
});
