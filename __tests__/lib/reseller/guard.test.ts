/**
 * @jest-environment node
 */

/**
 * `requireReseller()` (Milestone 5): the reseller is derived from the session only, in a fixed order
 * of checks, with the refusals the portal and its routes rely on.
 */

jest.mock('server-only', () => ({}));

const mockRequireAuth = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAuth: () => mockRequireAuth(),
}));
const mockUser = jest.fn();
const mockProfile = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUser(...a) },
    resellerProfile: { findUnique: (...a: unknown[]) => mockProfile(...a) },
  },
}));
const mockEnabled = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  isResellerProgramEnabled: () => mockEnabled(),
}));

import { AuthError } from '@/lib/auth/errors';
import {
  requireReseller,
  resolveResellerPageAccess,
} from '@/lib/reseller/guard';

const session = { user: { id: 'u1' } };
const profile = {
  id: 'rs1',
  userId: 'u1',
  partnerHandle: 'TON',
  status: 'ACTIVE',
  complianceStrikes: 0,
  taxDocStatus: 'PENDING',
  utmUrl: 'https://davintrade.example/?utm=ton',
};

beforeEach(() => {
  jest.resetAllMocks();
  mockRequireAuth.mockResolvedValue(session);
  mockUser.mockResolvedValue({ isActive: true, deletedAt: null });
  mockProfile.mockResolvedValue(profile);
  mockEnabled.mockResolvedValue(true);
});

async function refusal(): Promise<AuthError> {
  try {
    await requireReseller();
  } catch (error) {
    return error as AuthError;
  }
  throw new Error('expected a refusal');
}

describe('requireReseller', () => {
  it('returns the session and the profile found by the SESSION user id', async () => {
    const context = await requireReseller();

    expect(context.reseller.id).toBe('rs1');
    expect(mockProfile).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1' } })
    );
  });

  it('401 before anything else when there is no session', async () => {
    mockRequireAuth.mockRejectedValue(new AuthError('no', 'UNAUTHORIZED', 401));

    const error = await refusal();

    expect(error.statusCode).toBe(401);
    expect(mockUser).not.toHaveBeenCalled();
    expect(mockProfile).not.toHaveBeenCalled();
  });

  it.each([
    [{ isActive: false, deletedAt: null }],
    [{ isActive: true, deletedAt: new Date() }],
    [null],
  ])('403 ACCOUNT_DEACTIVATED for the user row %j', async (row) => {
    mockUser.mockResolvedValue(row);

    const error = await refusal();

    expect([error.statusCode, error.code]).toEqual([
      403,
      'ACCOUNT_DEACTIVATED',
    ]);
    expect(mockProfile).not.toHaveBeenCalled();
  });

  it('404 for a user who is not a reseller (a non-reseller learns nothing)', async () => {
    mockProfile.mockResolvedValue(null);

    const error = await refusal();

    expect([error.statusCode, error.code]).toEqual([404, 'NOT_FOUND']);
  });

  it.each(['PENDING_ONBOARDING', 'SUSPENDED', 'TERMINATED'])(
    '403 RESELLER_NOT_ACTIVE for a %s profile',
    async (status) => {
      mockProfile.mockResolvedValue({ ...profile, status });

      const error = await refusal();

      expect([error.statusCode, error.code]).toEqual([
        403,
        'RESELLER_NOT_ACTIVE',
      ]);
      expect(mockEnabled).not.toHaveBeenCalled();
    }
  );

  it('403 RESELLER_PROGRAM_DISABLED while the program switch is off', async () => {
    mockEnabled.mockResolvedValue(false);

    const error = await refusal();

    expect([error.statusCode, error.code]).toEqual([
      403,
      'RESELLER_PROGRAM_DISABLED',
    ]);
  });
});

describe('resolveResellerPageAccess', () => {
  it('maps each refusal to a destination', async () => {
    expect((await resolveResellerPageAccess()).kind).toBe('ok');

    mockRequireAuth.mockRejectedValueOnce(
      new AuthError('no', 'UNAUTHORIZED', 401)
    );
    expect((await resolveResellerPageAccess()).kind).toBe('login');

    mockProfile.mockResolvedValueOnce(null);
    expect((await resolveResellerPageAccess()).kind).toBe('not-a-reseller');

    mockProfile.mockResolvedValueOnce({ ...profile, status: 'SUSPENDED' });
    expect(await resolveResellerPageAccess()).toEqual({
      kind: 'unavailable',
      code: 'RESELLER_NOT_ACTIVE',
    });

    mockEnabled.mockResolvedValueOnce(false);
    expect(await resolveResellerPageAccess()).toEqual({
      kind: 'unavailable',
      code: 'RESELLER_PROGRAM_DISABLED',
    });
  });

  it('lets an unexpected error propagate (never a silent redirect)', async () => {
    mockUser.mockRejectedValueOnce(new Error('db down'));
    await expect(resolveResellerPageAccess()).rejects.toThrow('db down');
  });
});
