/**
 * @jest-environment node
 */
/**
 * UB-6a: requireAdmin() reports a refused account that is not an administrator, and nothing else.
 * The refusal itself is unchanged.
 */

const mockReport = jest.fn();
const mockFindUnique = jest.fn();
const mockGetServerSession = jest.fn();

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockFindUnique(...a) },
  },
}));
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));
jest.mock('@/lib/security/user-ban/privileged-route', () => ({
  __esModule: true,
  reportAdminRouteDenial: (...a: unknown[]) => mockReport(...a),
}));

import { AuthError } from '@/lib/auth/errors';
import { requireAdmin } from '@/lib/auth/session';
import { clearUserActiveCache } from '@/lib/auth/user-active';

const session = (user: Record<string, unknown> | null) =>
  mockGetServerSession.mockResolvedValue(user ? { user } : null);

const account = (over: Record<string, unknown> = {}) =>
  mockFindUnique.mockResolvedValue({
    id: 'user-1',
    role: 'USER',
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    tier: 'FREE',
    twoFactorEnabled: false,
    accountStatus: 'ACTIVE',
    ...over,
  });

async function refusal(): Promise<AuthError> {
  try {
    await requireAdmin();
  } catch (error) {
    return error as AuthError;
  }
  throw new Error('requireAdmin() did not refuse');
}

beforeEach(() => {
  jest.clearAllMocks();
  clearUserActiveCache();
  mockReport.mockResolvedValue(undefined);
});

describe('requireAdmin() and detection', () => {
  it('reports a signed-in account that is not an administrator', async () => {
    session({ id: 'user-1', role: 'USER' });
    account();
    const error = await refusal();
    expect(error.code).toBe('ADMIN_REQUIRED');
    expect(mockReport).toHaveBeenCalledWith('user-1');
  });

  it('refuses the same way when the report fails', async () => {
    session({ id: 'user-1', role: 'USER' });
    account();
    mockReport.mockRejectedValue(new Error('no'));
    const error = await refusal();
    expect(error.code).toBe('ADMIN_REQUIRED');
    expect(error.statusCode).toBe(403);
  });

  it('does not report a visitor who is not signed in', async () => {
    session(null);
    await refusal();
    expect(mockReport).not.toHaveBeenCalled();
  });

  it.each([
    ['has no two-factor', { twoFactorEnabled: false }, {}],
    ['did not complete a code', { twoFactorEnabled: true }, { mfa: false }],
  ])(
    'does not report an administrator who %s',
    async (_name, row, sessionExtra) => {
      // The session callback shows such an administrator as USER.
      session({ id: 'user-1', role: 'USER', ...sessionExtra });
      account({ role: 'ADMIN', ...row });
      await refusal();
      expect(mockReport).not.toHaveBeenCalled();
    }
  );

  it('does not report when the account cannot be read', async () => {
    session({ id: 'user-1', role: 'USER' });
    mockFindUnique.mockRejectedValue(new Error('database away'));
    await refusal();
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('does not report a session whose account is gone', async () => {
    session({ id: 'user-1', role: 'USER' });
    mockFindUnique.mockResolvedValue(null);
    await refusal();
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('does not report an administrator who passes', async () => {
    session({ id: 'user-1', role: 'ADMIN', mfa: true });
    account({ role: 'ADMIN', twoFactorEnabled: true });
    await expect(requireAdmin()).resolves.toBeDefined();
    expect(mockReport).not.toHaveBeenCalled();
  });
});
