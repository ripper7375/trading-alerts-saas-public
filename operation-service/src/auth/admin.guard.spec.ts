import { ExecutionContext, HttpException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';

import { AdminGuard } from './admin.guard';
import type { RequestUser } from './jwt-auth.guard';

const ADMIN: Partial<RequestUser> = { id: 'admin-1', role: 'ADMIN', mfa: true };

function contextFor(user: Partial<RequestUser> | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('AdminGuard', () => {
  const findUnique = jest.fn();
  const guard = new AdminGuard({
    user: { findUnique },
  } as unknown as PrismaService);

  const refused = async (
    user: Partial<RequestUser> | null = ADMIN
  ): Promise<{ status: number; error: unknown }> => {
    try {
      await guard.canActivate(contextFor(user ?? undefined));
    } catch (error) {
      if (error instanceof HttpException) {
        const body = error.getResponse() as { error: string };
        return { status: error.getStatus(), error: body.error };
      }
      throw error;
    }
    throw new Error('expected a refusal');
  };

  beforeEach(() => {
    findUnique.mockReset();
    findUnique.mockResolvedValue({ role: 'ADMIN', twoFactorEnabled: true });
  });

  it('lets an admin with two-factor on and a completed second factor through', async () => {
    await expect(guard.canActivate(contextFor(ADMIN))).resolves.toBe(true);

    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 'admin-1' },
      select: { role: true, twoFactorEnabled: true },
    });
  });

  it.each([
    ['nobody', null],
    ['a user', { id: 'u1', role: 'USER', mfa: true }],
  ])('refuses %s without asking the database', async (_name, user) => {
    await expect(refused(user)).resolves.toEqual({
      status: 403,
      error: 'ADMIN_REQUIRED',
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['has no row any more', null],
    ['is no admin any more', { role: 'USER', twoFactorEnabled: true }],
  ])('refuses an admin who %s', async (_name, row) => {
    findUnique.mockResolvedValue(row);

    await expect(refused()).resolves.toEqual({
      status: 403,
      error: 'ADMIN_REQUIRED',
    });
  });

  it('fails closed when the account cannot be read', async () => {
    findUnique.mockRejectedValue(new Error('database down'));

    await expect(refused()).resolves.toEqual({
      status: 403,
      error: 'ADMIN_ERROR',
    });
  });

  it.each([false, null, undefined])(
    'refuses an account whose two-factor flag is %s',
    async (twoFactorEnabled) => {
      findUnique.mockResolvedValue({ role: 'ADMIN', twoFactorEnabled });

      await expect(refused()).resolves.toEqual({
        status: 403,
        error: 'ADMIN_2FA_REQUIRED',
      });
    }
  );

  it.each([false, undefined])(
    'refuses a session whose mfa proof is %s',
    async (mfa) => {
      await expect(refused({ ...ADMIN, mfa })).resolves.toEqual({
        status: 403,
        error: 'ADMIN_MFA_REQUIRED',
      });
    }
  );
});
