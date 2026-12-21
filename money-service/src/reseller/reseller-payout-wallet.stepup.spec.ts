/**
 * Hardening 2026-12-21: changing `ResellerProfile.payoutWalletTrc20` fails closed without a fresh
 * Step-Up token, and with one it writes the wallet and a PAYOUT_WALLET_UPDATED audit row.
 *
 * This runs the REAL StepUpGuard in front of the REAL controller handler and the REAL service (only
 * Redis and Prisma are stand-ins), in the order Nest runs them: guard, then handler. The metadata
 * test in reseller-admin.controller.spec.ts proves the guard is declared; this proves what it does.
 */
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SignJWT } from 'jose';

import {
  PAYOUT_STEP_UP_AUDIENCE_APPROVAL,
  PAYOUT_STEP_UP_HEADER,
  PAYOUT_STEP_UP_ISSUER,
  PAYOUT_STEP_UP_PURPOSE,
  STEP_UP_REQUIRED_CODE,
  StepUpGuard,
} from '../auth/step-up.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import { createPrismaMock } from '../test-utils/prisma-mock';

import { ResellerAdminController } from './reseller-admin.controller';
import { ResellerAdminService } from './reseller-admin.service';
import type { ResellerBonusService } from './reseller-bonus.service';
import type { ResellerCompService } from './reseller-comp.service';

const SECRET = 'a-test-secret-of-sufficient-length-0123456789';
const ADMIN_ID = 'admin-1';
const NEW_WALLET = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const OLD_WALLET = 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj';

async function mint(
  options: { audience?: string; jti?: string; subject?: string } = {}
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ purpose: PAYOUT_STEP_UP_PURPOSE })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(PAYOUT_STEP_UP_ISSUER)
    .setAudience(options.audience ?? PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
    .setIssuedAt(now)
    .setExpirationTime(now + 120)
    .setSubject(options.subject ?? ADMIN_ID)
    .setJti(options.jti ?? `jti-${Math.random().toString(36).slice(2)}`)
    .sign(new TextEncoder().encode(SECRET));
}

describe('POST resellers/:id/payout-wallet behind the Step-Up', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  let prisma: ReturnType<typeof createPrismaMock>;
  let guard: StepUpGuard;
  let controller: ResellerAdminController;
  const used = new Set<string>();

  const handler = ResellerAdminController.prototype.setPayoutWallet;

  const contextFor = (token: string | undefined): ExecutionContext => {
    const request = {
      headers: token === undefined ? {} : { [PAYOUT_STEP_UP_HEADER]: token },
      user: { id: ADMIN_ID },
    } as Partial<AuthenticatedRequest>;
    return {
      getHandler: () => handler,
      getClass: () => ResellerAdminController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
  };

  /** What Nest does: the guard first; the handler only if the guard let the call through. */
  const call = async (token: string | undefined, body: unknown) => {
    await guard.canActivate(contextFor(token));
    return controller.setPayoutWallet('res-1', body, {
      user: { id: ADMIN_ID },
    } as never);
  };

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = SECRET;
    used.clear();
    const redis = {
      getClient: () => ({
        set: async (key: string, _v: string, ...args: unknown[]) => {
          if (args.includes('NX') && used.has(key)) return null;
          used.add(key);
          return 'OK';
        },
      }),
    } as unknown as RedisService;
    guard = new StepUpGuard(new Reflector(), redis);

    prisma = createPrismaMock();
    prisma.$transaction.mockImplementation((async (fn: unknown) =>
      (fn as (tx: unknown) => unknown)(prisma)) as never);
    prisma.resellerProfile.findUnique.mockResolvedValue({
      id: 'res-1',
      payoutWalletTrc20: OLD_WALLET,
    } as never);
    prisma.resellerProfile.update.mockResolvedValue({ id: 'res-1' } as never);
    prisma.resellerAuditLog.create.mockResolvedValue({} as never);

    controller = new ResellerAdminController(
      new ResellerAdminService(
        prisma as unknown as PrismaService,
        {} as unknown as ResellerCompService
      ),
      {} as unknown as ResellerBonusService
    );
  });

  afterAll(() => {
    if (originalSecret === undefined) delete process.env['NEXTAUTH_SECRET'];
    else process.env['NEXTAUTH_SECRET'] = originalSecret;
  });

  const expectNothingWritten = (): void => {
    expect(prisma.resellerProfile.update).not.toHaveBeenCalled();
    expect(prisma.resellerAuditLog.create).not.toHaveBeenCalled();
  };

  it('refuses a call with no Step-Up token (403) and changes nothing', async () => {
    const attempt = call(undefined, { payoutWalletTrc20: NEW_WALLET });
    await expect(attempt).rejects.toBeInstanceOf(ForbiddenException);
    await expect(attempt).rejects.toMatchObject({
      response: { code: STEP_UP_REQUIRED_CODE },
    });
    expectNothingWritten();
  });

  it.each([
    ['a token that is not a JWT', 'not-a-token'],
    ['an empty token', ''],
  ])('refuses %s and changes nothing', async (_name, token) => {
    await expect(
      call(token, { payoutWalletTrc20: NEW_WALLET })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expectNothingWritten();
  });

  it('refuses a token minted for another audience and changes nothing', async () => {
    const token = await mint({ audience: 'money-service:wise-recipient' });
    await expect(
      call(token, { payoutWalletTrc20: NEW_WALLET })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expectNothingWritten();
  });

  it('refuses a token minted for another admin and changes nothing', async () => {
    const token = await mint({ subject: 'someone-else' });
    await expect(
      call(token, { payoutWalletTrc20: NEW_WALLET })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expectNothingWritten();
  });

  it('with a valid token writes the new wallet and one PAYOUT_WALLET_UPDATED audit row', async () => {
    const token = await mint();
    await expect(
      call(token, { payoutWalletTrc20: NEW_WALLET })
    ).resolves.toEqual({ resellerId: 'res-1', changed: true, cleared: false });

    expect(prisma.resellerProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { payoutWalletTrc20: NEW_WALLET } })
    );
    expect(prisma.resellerAuditLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.resellerAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'PAYOUT_WALLET_UPDATED',
        actorId: ADMIN_ID,
        entityId: 'res-1',
      }),
    });
    // the audit row carries no address and the response carries none either
    const audit = JSON.stringify(
      prisma.resellerAuditLog.create.mock.calls[0]?.[0]
    );
    expect(audit).not.toContain(NEW_WALLET);
    expect(audit).not.toContain(OLD_WALLET);
  });

  it('one token opens one call: replaying it is refused and writes nothing more', async () => {
    const token = await mint({ jti: 'jti-replay' });
    await call(token, { payoutWalletTrc20: NEW_WALLET });
    prisma.resellerProfile.update.mockClear();
    prisma.resellerAuditLog.create.mockClear();

    await expect(
      call(token, { payoutWalletTrc20: OLD_WALLET })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expectNothingWritten();
  });

  it('with a valid token still refuses a wallet with a bad checksum, and changes nothing', async () => {
    const token = await mint();
    await expect(
      call(token, { payoutWalletTrc20: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u' })
    ).rejects.toMatchObject({ status: 400 });
    expectNothingWritten();
  });

  it('with a valid token, an empty body can never be read as "clear the wallet"', async () => {
    const token = await mint();
    await expect(call(token, {})).rejects.toMatchObject({ status: 400 });
    expectNothingWritten();
  });
});
