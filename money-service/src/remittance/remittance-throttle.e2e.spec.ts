/**
 * The remittance rate limits in a real Nest app with the global ThrottlerGuard: counted by the
 * account of a verified token, not by the address the web app's calls share.
 */

import {
  CanActivate,
  ExecutionContext,
  INestApplication,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import hkdf from '@panva/hkdf';
import { EncryptJWT } from 'jose';
import request from 'supertest';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';

import { RemittanceOrderController } from './remittance-order.controller';
import { RemittanceOrderService } from './remittance-order.service';
import { RemittanceProofService } from './remittance-proof.service';

const SECRET = 'test-nextauth-secret-value-not-real';

async function tokenFor(id: string, secret: string = SECRET): Promise<string> {
  const key = await hkdf(
    'sha256',
    secret,
    '',
    'NextAuth.js Generated Encryption Key',
    32
  );
  return new EncryptJWT({ id, email: `${id}@example.com` })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + 3600)
    .encrypt(key);
}

/** Stands in for JwtAuthGuard, which needs the database; it runs after the throttler. */
const signedIn: CanActivate = {
  canActivate(context: ExecutionContext) {
    context.switchToHttp().getRequest().user = { id: 'whoever' };
    return true;
  },
};

describe('remittance rate limits', () => {
  let app: INestApplication;
  const original = process.env['NEXTAUTH_SECRET'];

  beforeEach(async () => {
    process.env['NEXTAUTH_SECRET'] = SECRET;
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])],
      controllers: [RemittanceOrderController],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: RemittanceProofService, useValue: {} },
        {
          provide: RemittanceOrderService,
          useValue: {
            create: async () => ({ ok: true }),
            getForOwner: async () => ({ ok: true }),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(signedIn)
      .compile();
    app = moduleRef.createNestApplication();
    // So that a test can speak from another address.
    app.getHttpAdapter().getInstance().set('trust proxy', true);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    process.env['NEXTAUTH_SECRET'] = original;
  });

  const post = (token: string, ip = '10.0.0.1') =>
    request(app.getHttpServer())
      .post('/remittance/orders')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Forwarded-For', ip)
      .send({ countryCode: 'PH' });

  const spend = async (token: string, times: number) => {
    for (let i = 0; i < times; i += 1) {
      await post(token).expect(201);
    }
  };

  it('gives each account its own bucket behind one address', async () => {
    const [a, b] = await Promise.all([tokenFor('user-a'), tokenFor('user-b')]);

    await spend(a, 10);
    await post(a).expect(429);
    await post(b).expect(201);
  });

  it('follows the account to another address', async () => {
    const a = await tokenFor('user-a');

    await spend(a, 10);
    await post(a, '10.9.9.9').expect(429);
  });

  it('counts a token that does not verify by address: a made-up one buys no new bucket', async () => {
    const forged = await Promise.all(
      Array.from({ length: 11 }, (_, i) =>
        tokenFor(`ghost-${i}`, 'another-secret')
      )
    );

    for (const token of forged.slice(0, 10)) {
      await post(token).expect(201);
    }
    await post(forged[10]!).expect(429);
    await post(await tokenFor('user-b')).expect(201);
  });

  it('limits reading an order per account too', async () => {
    const a = await tokenFor('user-a');
    const get = () =>
      request(app.getHttpServer())
        .get('/remittance/orders/RMT-PH-20270102-ABCD2345')
        .set('Authorization', `Bearer ${a}`);

    for (let i = 0; i < 60; i += 1) await get().expect(200);
    const refused = await get();

    expect(refused.status).toBe(429);
    expect((await post(a)).status).toBe(201);
  });
});
