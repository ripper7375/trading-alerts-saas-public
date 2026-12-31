/**
 * @jest-environment node
 */
/**
 * UB-5b: where the sign-up guard sits in the OAuth sign-in. The `signIn` callback asks it only for a
 * person with no account, and its refusal is the answer; the adapter then names the new account on
 * the record. NextAuth's own `callbackHandler` carries the reference from one to the other.
 *
 * @module __tests__/lib/auth/signup-guard-oauth.test
 */

const mockUserFindUnique = jest.fn();
const mockUserCreate = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: {
      findUnique: (...a: unknown[]) => mockUserFindUnique(...a),
      update: jest.fn(),
      create: (...a: unknown[]) => mockUserCreate(...a),
    },
    account: { findUnique: jest.fn().mockResolvedValue(null) },
  },
}));

const mockGuard = jest.fn();
const mockLink = jest.fn();
jest.mock('@/lib/identity/signup-guard', () => ({
  guardOAuthSignup: (...a: unknown[]) => mockGuard(...a),
  linkSignupEvent: (...a: unknown[]) => mockLink(...a),
}));

import { authOptions } from '@/lib/auth/auth-options';

type SignInCallback = (params: {
  user: Record<string, unknown>;
  account: Record<string, unknown> | null;
  profile?: Record<string, unknown>;
}) => Promise<unknown>;

const signIn = authOptions.callbacks!.signIn as unknown as SignInCallback;

const account = {
  type: 'oauth',
  provider: 'google',
  providerAccountId: '1001',
};
const profile = { email_verified: true };
const newUser = () => ({
  id: '1001',
  email: 'new@example.com',
  name: 'New',
  image: null,
});

beforeEach(() => {
  mockUserFindUnique.mockReset().mockResolvedValue(null);
  mockUserCreate.mockReset().mockResolvedValue({ id: 'user-new' });
  mockGuard.mockReset().mockResolvedValue({ refused: false });
  mockLink.mockReset().mockResolvedValue(undefined);
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

describe('first OAuth sign-in', () => {
  it('is asked of the guard with the provider account and the address', async () => {
    await expect(signIn({ user: newUser(), account, profile })).resolves.toBe(
      true
    );

    expect(mockGuard).toHaveBeenCalledWith({
      provider: 'google',
      providerAccountId: '1001',
      email: 'new@example.com',
    });
  });

  it('is turned away with the reference and nothing else', async () => {
    mockGuard.mockResolvedValue({ refused: true, ref: 'SB-ABC123' });

    await expect(signIn({ user: newUser(), account, profile })).resolves.toBe(
      '/login?error=SIGNUP_BLOCKED&signup_ref=SB-ABC123'
    );
  });

  it('is not asked for someone who already has an account', async () => {
    mockUserFindUnique.mockResolvedValue({
      id: 'user-old',
      isActive: true,
      accountStatus: 'ACTIVE',
      role: 'USER',
      emailVerified: new Date(),
      image: 'x',
      twoFactorEnabled: false,
      accounts: [{ id: 'a' }],
    });

    await expect(signIn({ user: newUser(), account, profile })).resolves.toBe(
      true
    );
    expect(mockGuard).not.toHaveBeenCalled();
  });

  async function createThrough(user: Record<string, unknown>) {
    const dir = '../../../node_modules/next-auth/core/lib/';
    const handler = jest.requireActual(`${dir}callback-handler`).default;
    await handler({
      sessionToken: undefined,
      profile: user,
      account,
      options: {
        adapter: {
          ...authOptions.adapter,
          getUserByAccount: jest.fn().mockResolvedValue(null),
          getUserByEmail: jest.fn().mockResolvedValue(null),
          linkAccount: jest.fn().mockResolvedValue(undefined),
        },
        jwt: {},
        events: {},
        provider: {},
        session: { strategy: 'jwt', maxAge: 60 },
      },
    });
  }

  it('names the new account on the record of a flagged sign-up', async () => {
    mockGuard.mockResolvedValue({ refused: false, eventRef: 'SB-REV001' });
    const user = newUser();

    await signIn({ user, account, profile });
    await createThrough(user);

    expect(mockUserCreate).toHaveBeenCalledTimes(1);
    expect(mockUserCreate.mock.calls[0]![0].data).not.toHaveProperty(
      'signupEventRef'
    );
    expect(mockLink).toHaveBeenCalledWith('SB-REV001', 'user-new');
  });

  it('links nothing for a sign-up the guard did not record', async () => {
    const user = newUser();

    await signIn({ user, account, profile });
    await createThrough(user);

    expect(mockLink).not.toHaveBeenCalled();
  });
});
