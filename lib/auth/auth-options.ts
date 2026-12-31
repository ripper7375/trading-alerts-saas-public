import 'server-only';

import { PrismaAdapter } from '@next-auth/prisma-adapter';
import { type NextAuthOptions } from 'next-auth';
import type { Account, Profile, User } from 'next-auth';
import type { Adapter, AdapterAccount, AdapterUser } from 'next-auth/adapters';
import CredentialsProvider from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import GoogleProvider from 'next-auth/providers/google';
import LinkedInProvider from 'next-auth/providers/linkedin';
import TwitterProvider from 'next-auth/providers/twitter';

import { ACCOUNT_DEACTIVATED_CODE } from '@/lib/account/deletion';
import { ACCOUNT_SUSPENDED_PATH } from '@/lib/auth/account-suspended';
import { markAccountSuspended } from '@/lib/auth/account-suspended-notice';
import { sessionCookieDomain } from '@/lib/auth/cookie-domain';
import { clearAppealTicket, issueAppealTicket } from '@/lib/auth/appeal-ticket';
import { paymentDetailsForWrite } from '@/lib/affiliate/payment-details-crypto';
import {
  LOGIN_ACCOUNT_LIMIT,
  LOGIN_IP_LIMIT,
  LOGIN_WINDOW_SECONDS,
  clear,
  clientIp,
  release,
  reserve,
  throttleKeys,
} from '@/lib/auth/auth-throttle';
import { BCRYPT_COST } from '@/lib/auth/password-hash';
import {
  SIGNUP_BLOCKED_CODE,
  SIGNUP_REFERENCE_PARAM,
} from '@/lib/auth/signup-blocked';
import {
  COMPLETION_USED_TTL_SECONDS,
  TWO_FACTOR_VERIFIED,
  TwoFactorUnavailableError,
  consumeOnce,
  signChallenge,
  twoFactorKeys,
  verifyTwoFactorToken,
} from '@/lib/auth/two-factor-token';
import {
  ADAPTER_USER_SELECT,
  CREDENTIALS_USER_SELECT,
  ID_ONLY_SELECT,
  SESSION_USER_SELECT,
} from '@/lib/auth/user-select';
import {
  SESSION_EXPIRED_CODE,
  SESSION_REVOKED_CODE,
  endSession,
  getDeviceSessionState,
  ACCOUNT_BANNED_CODE,
  getSessionState,
  isAccountBarred,
  judgeDeviceSession,
  judgeSession,
  startSession,
  enforceDeviceCap,
  type EvictedDevice,
} from '@/lib/auth/user-active';
import { prisma } from '@/lib/db/prisma';
import { scheduleIdentityRecord } from '@/lib/identity/record';
import { guardOAuthSignup, linkSignupEvent } from '@/lib/identity/signup-guard';
import {
  describeDevice,
  markSessionEnded,
  scheduleSignInAlert,
} from '@/lib/security/sign-in-alerts';
import {
  TURNSTILE_FAILED_CODE,
  verifyTurnstile,
} from '@/lib/security/turnstile';
import type { UserTier, UserRole } from '@/types';

// Helper to check if OAuth provider credentials are configured
const isGoogleConfigured = !!(
  process.env['GOOGLE_CLIENT_ID'] && process.env['GOOGLE_CLIENT_SECRET']
);
const isTwitterConfigured = !!(
  process.env['TWITTER_CLIENT_ID'] && process.env['TWITTER_CLIENT_SECRET']
);
const isLinkedInConfigured = !!(
  process.env['LINKEDIN_CLIENT_ID'] && process.env['LINKEDIN_CLIENT_SECRET']
);

// The app is reachable on both https://davintrade.app (apex, NEXTAUTH_URL)
// and https://www.davintrade.app. NEXTAUTH_URL is fixed to one host, so
// NextAuth always builds the OAuth redirect_uri it sends to Google/Twitter/
// LinkedIn from that one host - regardless of which host a given user was
// actually browsing when they clicked "Sign in". The state/PKCE cookies set
// during signin used to be host-only (no `domain` below), so a user who
// started the flow on the *other* host arrived at the callback with none of
// the cookies NextAuth needed to validate - it threw, and that surfaced as
// `error=Callback` even though the provider's own consent screen succeeded.
// `.davintrade.app` (leading dot) makes these cookies valid for the apex
// domain AND every subdomain, so whichever host the callback lands on, the
// cookie set on the other host is still there.
// Gated on VERCEL_ENV (not NODE_ENV): Vercel sets NODE_ENV=production for
// *both* the real production deployment and preview deployments on
// *.vercel.app - a `.davintrade.app` Domain attribute is invalid for a
// vercel.app host and browsers silently drop the cookie rather than error,
// which would break OAuth on every preview deploy. VERCEL_ENV is
// 'production' only for the real davintrade.app deployment.
const COOKIE_DOMAIN = sessionCookieDomain();

// Log which providers are configured (helpful for debugging)
if (process.env.NODE_ENV === 'development') {
  console.log('[Auth] OAuth providers configured:', {
    google: isGoogleConfigured,
    twitter: isTwitterConfigured,
    linkedin: isLinkedInConfigured,
  });
}

/**
 * Custom Prisma Adapter that extends the default adapter to set default values
 * for new OAuth users (tier: FREE, role: USER, emailVerified: now)
 */
/** The columns `ADAPTER_USER_SELECT` returns. */
type AdapterUserRow = {
  id: string;
  name: string | null;
  email: string;
  emailVerified: Date | null;
  image: string | null;
};

/**
 * This app's `AdapterUser` also declares tier, role, isAffiliate, isActive and the two dates, but
 * NextAuth only reads id, email, name, image and emailVerified from an adapter user, and the `jwt`
 * callback below reads the rest fresh from the database (its fallback tests `'tier' in user`).
 * So the narrow row is handed over as it is.
 */
const toAdapterUser = (row: AdapterUserRow): AdapterUser => row as AdapterUser;
const toAdapterUserOrNull = (row: AdapterUserRow | null): AdapterUser | null =>
  row ? toAdapterUser(row) : null;

/** A reference the sign-up guard puts on a new person's profile, for the adapter to read. */
type SignupProfile = { signupEventRef?: string };

function CustomPrismaAdapter(): Adapter {
  // @next-auth/prisma-adapter's PrismaAdapter() signature is hardcoded to
  // the default '@prisma/client' PrismaClient type (not generic) — it never
  // touches marketDataV6 or $metrics, only User/Account/Session/
  // VerificationToken (unchanged by the Session 2-3 FK audit), so this cast
  // is safe: the runtime shape it actually calls into is identical.
  const baseAdapter = PrismaAdapter(
    prisma as unknown as Parameters<typeof PrismaAdapter>[0]
  );

  return {
    ...baseAdapter,
    // Override createUser to set default tier, role, and auto-verify OAuth users
    createUser: async (data: Omit<AdapterUser, 'id'>) => {
      try {
        console.log('[OAuth] Creating user');
        const user = await prisma.user.create({
          data: {
            email: data.email,
            name: data.name,
            image: data.image,
            emailVerified: data.emailVerified ?? new Date(), // Auto-verify OAuth users
            tier: 'FREE',
            role: 'USER',
            isAffiliate: false,
          },
          // Only what NextAuth needs back: the INSERT must not RETURN columns the
          // database may not have yet (see lib/auth/user-select.ts).
          select: ADAPTER_USER_SELECT,
        });
        console.log('[OAuth] User created successfully:', user.id);
        // UB-5b: the record of a flagged sign-up gets the account it made. NextAuth hands
        // the profile the `signIn` callback saw on to here.
        const flagged = (data as SignupProfile).signupEventRef;
        if (flagged) await linkSignupEvent(flagged, user.id);
        return toAdapterUser(user);
      } catch (error) {
        console.error('[OAuth] Error creating user:', error);
        throw error;
      }
    },
    // The base adapter reads and returns whole `User` rows (`findUnique` with no
    // `select`, `account.select.user = true`, `include: { user: true }`). Each method
    // that returns a user is replaced here by the same call with an explicit
    // `select`, so a column the sign-in does not use can be added to the schema ahead
    // of its migration without breaking sign-in (lib/auth/user-select.ts).
    getUser: async (id: string) =>
      toAdapterUserOrNull(
        await prisma.user.findUnique({
          where: { id },
          select: ADAPTER_USER_SELECT,
        })
      ),
    getUserByEmail: async (email: string) =>
      toAdapterUserOrNull(
        await prisma.user.findUnique({
          where: { email },
          select: ADAPTER_USER_SELECT,
        })
      ),
    updateUser: async ({
      id,
      ...data
    }: Partial<AdapterUser> & Pick<AdapterUser, 'id'>) =>
      toAdapterUser(
        await prisma.user.update({
          where: { id },
          data,
          select: ADAPTER_USER_SELECT,
        })
      ),
    deleteUser: async (id: string) =>
      toAdapterUser(
        await prisma.user.delete({
          where: { id },
          select: ADAPTER_USER_SELECT,
        })
      ),
    // Only used by a database session strategy (this app uses JWT); kept correct anyway.
    getSessionAndUser: async (sessionToken: string) => {
      const row = await prisma.session.findUnique({
        where: { sessionToken },
        select: {
          id: true,
          sessionToken: true,
          userId: true,
          expires: true,
          user: { select: ADAPTER_USER_SELECT },
        },
      });
      if (!row) return null;
      const { user, ...session } = row;
      return { user: toAdapterUser(user), session };
    },
    // Diagnostic wrappers (a failure in these during the OAuth callback used to bubble
    // up as a bare `error=Callback` with nothing in the server logs to say why).
    linkAccount: async (account: AdapterAccount) => {
      try {
        console.log(
          '[OAuth] Linking account:',
          account.provider,
          'to user:',
          account.userId
        );
        const result = await baseAdapter.linkAccount!(account);
        console.log('[OAuth] Account linked successfully:', account.provider);
        return result;
      } catch (error) {
        console.error(
          '[OAuth] Error linking account:',
          account.provider,
          error
        );
        throw error;
      }
    },
    getUserByAccount: async (
      providerAccountId: Pick<AdapterAccount, 'provider' | 'providerAccountId'>
    ) => {
      try {
        const account = await prisma.account.findUnique({
          where: { provider_providerAccountId: providerAccountId },
          select: { user: { select: ADAPTER_USER_SELECT } },
        });
        const user = toAdapterUserOrNull(account?.user ?? null);
        console.log(
          '[OAuth] getUserByAccount:',
          providerAccountId.provider,
          'found:',
          !!user
        );
        return user;
      } catch (error) {
        console.error(
          '[OAuth] Error in getUserByAccount:',
          providerAccountId.provider,
          error
        );
        throw error;
      }
    },
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 0. CREDENTIALS SIGN-IN HELPERS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** What the `jwt` callback throws when a sign-in cannot be tied to an account. */
const SIGN_IN_FAILED_CODE = 'SIGN_IN_FAILED';

/**
 * Refuses a session read by throwing `code`; NextAuth turns the throw into "no session" and
 * clears the cookie. For the two codes that mean "this session ended" (revoked, expired) the
 * notice cookie for the login page is requested first (WS-21), and for a suspended account the
 * notice that takes the browser to /account-suspended. Both are best effort and can never
 * change the refusal: they are refused themselves where cookies are read-only (a server render).
 */
async function refuseSession(code: string): Promise<never> {
  if (code === ACCOUNT_BANNED_CODE) {
    await markAccountSuspended();
  }
  if (code === SESSION_REVOKED_CODE || code === SESSION_EXPIRED_CODE) {
    try {
      await markSessionEnded();
    } catch {
      // The notice is a courtesy; the refusal below is what matters.
    }
  }
  throw new Error(code);
}

/**
 * The `email` the verify-2fa page sends, with the one-use completion token in `password`, to finish
 * a sign-in that already passed the password step. Compared before any e-mail normalization: it is
 * never an address.
 */
const TWO_FACTOR_VERIFIED_SENTINEL = '__2fa_verified__';

/** What the credentials sign-in reads of a `User` to build the object NextAuth gets. */
interface CredentialsUserRow {
  id: string;
  email: string;
  name: string | null;
  image: string | null;
  tier: string;
  role: string;
  isAffiliate: boolean;
  emailVerified: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toAuthUser(user: CredentialsUserRow): User {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    tier: user.tier as 'FREE' | 'PRO',
    role: (user.role === 'ADMIN' ? 'ADMIN' : 'USER') as 'USER' | 'ADMIN',
    isAffiliate: user.isAffiliate,
    emailVerified: user.emailVerified,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/**
 * The second step of a 2FA sign-in (CODE-01A). The token must be a COMPLETION minted by the verify
 * step (a challenge, a `2fa_verification` token of an earlier version or any other JWT is refused)
 * and is spent by this call. Any token or Redis failure is the same `INVALID_CREDENTIALS`: the
 * client learns nothing about why.
 */
async function completeTwoFactorSignIn(completionToken: string): Promise<User> {
  let userId: string;
  try {
    const claims = verifyTwoFactorToken(completionToken, TWO_FACTOR_VERIFIED);
    const first = await consumeOnce(
      twoFactorKeys.used(claims.jti),
      COMPLETION_USED_TTL_SECONDS
    );
    if (!first) {
      throw new Error('completion already used');
    }
    userId = claims.userId;
  } catch (error) {
    if (error instanceof TwoFactorUnavailableError) {
      console.error('[Auth] Two-factor state unavailable; sign-in refused');
    }
    throw new Error('INVALID_CREDENTIALS');
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: CREDENTIALS_USER_SELECT,
  });
  if (!user) {
    throw new Error('INVALID_CREDENTIALS');
  }

  // The account can be banned or locked, or lose its 2FA, between the code and this call.
  if (isAccountBarred(user)) {
    // The code proved the account is theirs: a ticket to appeal (UB-4).
    await issueAppealTicket(user.id);
    throw new Error(ACCOUNT_BANNED_CODE);
  }
  if (!user.isActive) {
    throw new Error(ACCOUNT_DEACTIVATED_CODE);
  }
  if (user.emailVerified === null || user.emailVerified === undefined) {
    throw new Error('EMAIL_NOT_VERIFIED');
  }
  if (!user.twoFactorEnabled) {
    throw new Error('INVALID_CREDENTIALS');
  }

  // WS-20: the one place a proof of the second factor is made. The jwt callback copies it onto the
  // token; a password sign-in, an OAuth sign-in and a refresh never carry it.
  return { ...toAuthUser(user), mfa: true };
}

/** Whether this OAuth identity is already linked to that account. */
async function isLinkedTo(account: Account, userId: string): Promise<boolean> {
  const linked = await prisma.account.findUnique({
    where: {
      provider_providerAccountId: {
        provider: account.provider,
        providerAccountId: account.providerAccountId,
      },
    },
    select: { userId: true },
  });
  return linked?.userId === userId;
}

/**
 * WS-20 (D-22): who, if anyone, is owed a second factor by an OAuth sign-in: the account NextAuth
 * is about to sign the identity in as, when that account has two-factor authentication.
 *
 * - An identity already linked (an `Account` row) signs in as the account that owns the link,
 *   whatever address the provider reports.
 * - An unlinked Google identity (its address is verified: the caller refused it otherwise) is linked
 *   to the account that already uses the address (`allowDangerousEmailAccountLinking`).
 * - Any other unlinked identity is signed in as nobody: NextAuth answers `OAuthAccountNotLinked`.
 *   It gets no challenge, so an unverified X or LinkedIn profile with a victim's address learns
 *   nothing and cannot start the code page.
 */
async function secondFactorOwner(
  account: Account,
  addressOwner: { id: string; twoFactorEnabled: boolean | null } | null,
  address: string
): Promise<{ userId: string; email: string } | null> {
  const linked = await prisma.account.findUnique({
    where: {
      provider_providerAccountId: {
        provider: account.provider,
        providerAccountId: account.providerAccountId,
      },
    },
    select: {
      user: { select: { id: true, email: true, twoFactorEnabled: true } },
    },
  });
  if (linked?.user) {
    return linked.user.twoFactorEnabled === true
      ? { userId: linked.user.id, email: linked.user.email }
      : null;
  }
  if (
    account.provider === 'google' &&
    addressOwner?.twoFactorEnabled === true
  ) {
    return { userId: addressOwner.id, email: address };
  }
  return null;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// 1. NEXT AUTH CONFIGURATION
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * NextAuth Configuration — OAuth (Google, Twitter/X, LinkedIn) + Credentials fallback
 *
 * Email/password login routes through operation-service via `/api/auth/token-login`
 * when `NEXT_PUBLIC_AUTH_BRIDGE_ENABLED=true` (see `lib/auth/auth-bridge-flag.ts`),
 * while `CredentialsProvider` below remains the fallback path when the bridge flag
 * is off. OAuth sign-in stays handled here permanently (DECISION-LOG.md F56).
 *
 * Features:
 * - Google OAuth 2.0 for seamless user authentication
 * - Twitter/X OAuth 2.0 for social login
 * - LinkedIn OAuth 2.0 for social login
 * - JWT session strategy for serverless-friendly authentication
 * - Verified-only account linking (security-first)
 * - Tier, role, and affiliate status in JWT and session
 * - Automatic OAuth user verification
 * - Profile picture fallback from Google OAuth
 */
export const authOptions: NextAuthOptions = {
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // AUTHENTICATION PROVIDERS
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  providers: [
    CredentialsProvider({
      id: 'credentials',
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
        turnstileToken: { label: 'Turnstile token', type: 'text' },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error('INVALID_CREDENTIALS');
        }

        // The second step of a 2FA sign-in (see completeTwoFactorSignIn).
        if (credentials.email === TWO_FACTOR_VERIFIED_SENTINEL) {
          return completeTwoFactorSignIn(credentials.password);
        }

        // CODE-15: with TURNSTILE_SECRET_KEY set, a sign-in needs a Cloudflare Turnstile token
        // that Cloudflare accepts. It is checked FIRST: before an attempt is counted, so a bot
        // with no token cannot burn a victim's failed-password budget, and before any database
        // or bcrypt work. Not asked at the second step of a 2FA sign-in above, which continues
        // a sign-in that already passed it. Unset: skipped (local development). The error text
        // is the code login-form.tsx turns into its security-check message.
        const humanCheck = await verifyTurnstile(
          credentials.turnstileToken,
          clientIp(req?.headers)
        );
        if (!humanCheck.ok) {
          throw new Error(TURNSTILE_FAILED_CODE);
        }

        const email = credentials.email.toLowerCase().trim();

        // 1. Check if email matches a predefined non-admin test account (local development and
        // tests only)
        const FIXED_TEST_ACCOUNTS: Record<
          string,
          {
            passwords: string[];
            tier: 'FREE' | 'PRO';
            role: 'USER' | 'ADMIN';
            name: string;
            isAffiliate: boolean;
          }
        > = {
          'free-test@trading-alerts.test': {
            passwords: ['TestPassword123!'],
            tier: 'FREE',
            role: 'USER',
            name: 'Free Test User',
            isAffiliate: false,
          },
          'pro-test@trading-alerts.test': {
            passwords: ['TestPassword123!'],
            tier: 'PRO',
            role: 'USER',
            name: 'Pro Test User',
            isAffiliate: false,
          },
          'affiliate-test@trading-alerts.test': {
            passwords: ['AffiliatePassword123!', 'TestPassword123!'],
            tier: 'FREE',
            role: 'USER',
            name: 'Affiliate Test User',
            isAffiliate: true,
          },
          'affiliate-pro-test@trading-alerts.test': {
            passwords: ['AffiliatePassword123!', 'TestPassword123!'],
            tier: 'PRO',
            role: 'USER',
            name: 'Affiliate Pro Test User',
            isAffiliate: true,
          },
        };

        const runtimeNodeEnv = Reflect.get(process.env, 'NODE_ENV') as
          | string
          | undefined;
        // CODE-08: these passwords are in the source. Any Vercel deployment sets VERCEL_ENV, Preview
        // included, so on one of them the account must come from the database like any other.
        const isTestAccountsAllowed =
          (runtimeNodeEnv === 'development' || runtimeNodeEnv === 'test') &&
          !process.env['VERCEL_ENV'];
        const fixed = isTestAccountsAllowed
          ? FIXED_TEST_ACCOUNTS[email]
          : undefined;
        if (fixed) {
          const isPasswordValid = fixed.passwords.includes(
            credentials.password
          );
          if (!isPasswordValid) {
            throw new Error('INVALID_CREDENTIALS');
          }

          try {
            const hashed = await bcrypt.hash(credentials.password, BCRYPT_COST);
            const dbUser = await prisma.user.upsert({
              where: { email },
              update: {
                name: fixed.name,
                password: hashed,
                tier: fixed.tier,
                role: fixed.role,
                isAffiliate: fixed.isAffiliate,
                emailVerified: new Date(),
                isActive: true,
              },
              create: {
                email,
                name: fixed.name,
                password: hashed,
                tier: fixed.tier,
                role: fixed.role,
                isAffiliate: fixed.isAffiliate,
                emailVerified: new Date(),
                isActive: true,
              },
              select: SESSION_USER_SELECT,
            });

            if (fixed.isAffiliate) {
              const existingProfile = await prisma.affiliateProfile.findUnique({
                where: { userId: dbUser.id },
              });
              if (!existingProfile) {
                const code = email.includes('pro') ? 'PROTESTAFF' : 'TESTAFF10';
                await prisma.affiliateProfile.create({
                  data: {
                    userId: dbUser.id,
                    fullName: fixed.name,
                    country: 'US',
                    paymentMethod: 'PAYPAL',
                    ...paymentDetailsForWrite({}),
                    status: 'ACTIVE',
                    verifiedAt: new Date(),
                    affiliateCodes: {
                      create: {
                        code,
                        discountPercent: 10,
                        commissionPercent: 15,
                        status: 'ACTIVE',
                        expiresAt: new Date(
                          Date.now() + 365 * 24 * 60 * 60 * 1000
                        ),
                      },
                    },
                  },
                });
              }
            }

            return {
              id: dbUser.id,
              email: dbUser.email,
              name: dbUser.name,
              image: dbUser.image,
              tier: dbUser.tier as 'FREE' | 'PRO',
              role: (dbUser.role === 'ADMIN' ? 'ADMIN' : 'USER') as
                | 'USER'
                | 'ADMIN',
              isAffiliate: dbUser.isAffiliate,
              emailVerified: dbUser.emailVerified,
              isActive: dbUser.isActive,
              createdAt: dbUser.createdAt,
              updatedAt: dbUser.updatedAt,
            };
          } catch (dbErr) {
            console.warn(
              '[Auth] Direct DB upsert failed, returning session object:',
              dbErr
            );
            return {
              id: `test-user-${email.replace(/[^a-zA-Z0-9]/g, '-')}`,
              email,
              name: fixed.name,
              image: null,
              tier: fixed.tier,
              role: fixed.role,
              isAffiliate: fixed.isAffiliate,
              emailVerified: new Date(),
              isActive: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
          }
        }

        // 2. CODE-01B: failed passwords are limited per account (5 in 15 minutes) and per client
        // address (20 in 15 minutes). The attempt is counted BEFORE the password is looked at,
        // so a parallel burst cannot get past the limit; a right password gives the budget
        // back. An unknown e-mail counts like a wrong password, so nothing tells the two apart.
        // Past the limit even the right password is refused, before any database or bcrypt
        // work. NextAuth turns a thrown error into a 401 whose `error` is this message (never a
        // 429), and login-form.tsx shows its generic message for it. The account key is shared
        // with operation-service (decision D-4). Redis down: open (D-1).
        const ip = clientIp(req?.headers);
        const accountKey = throttleKeys.loginAccount(email);
        const ipKey = ip ? throttleKeys.loginIp(ip) : null;
        const attempt = await reserve([
          {
            key: accountKey,
            limit: LOGIN_ACCOUNT_LIMIT,
            windowSeconds: LOGIN_WINDOW_SECONDS,
          },
          ...(ipKey
            ? [
                {
                  key: ipKey,
                  limit: LOGIN_IP_LIMIT,
                  windowSeconds: LOGIN_WINDOW_SECONDS,
                },
              ]
            : []),
        ]);
        if (attempt.blocked) {
          throw new Error('RATE_LIMITED');
        }

        // 3. Regular user database lookup
        const user = await prisma.user
          .findUnique({
            where: { email },
            select: CREDENTIALS_USER_SELECT,
          })
          .catch(async (error: unknown) => {
            // The database failed, not the password: the attempt does not count.
            await release([accountKey, ...(ipKey ? [ipKey] : [])]);
            throw error;
          });

        if (!user || !user.password) {
          throw new Error('INVALID_CREDENTIALS');
        }

        const isPasswordValid = await bcrypt.compare(
          credentials.password,
          user.password
        );

        if (!isPasswordValid) {
          throw new Error('INVALID_CREDENTIALS');
        }

        // The password is right (whatever else is wrong with the account): the account's run of
        // failures ends, and the address is not charged for a failure.
        await Promise.all([clear([accountKey]), release(ipKey ? [ipKey] : [])]);

        // Banned or terminated (UB-2a). After the password check, like the deactivation below, and
        // before the 2FA step. A terminated account is also inactive, so this comes first.
        if (isAccountBarred(user)) {
          // The password proved the account is theirs: a ticket to appeal (UB-4).
          await issueAppealTicket(user.id);
          throw new Error(ACCOUNT_BANNED_CODE);
        }

        // Locked by a confirmed account deletion (F21) or suspended by an admin. After the
        // password check, so only someone who knows the password learns the account's state.
        if (!user.isActive) {
          throw new Error(ACCOUNT_DEACTIVATED_CODE);
        }

        if (user.emailVerified === null || user.emailVerified === undefined) {
          throw new Error('EMAIL_NOT_VERIFIED');
        }

        // CODE-01A: a user with 2FA is asked for a code. The challenge travels in the error
        // message to login-form.tsx, which sends the user to /verify-2fa; the session comes from
        // the completion step above.
        if (user.twoFactorEnabled) {
          throw new Error(
            `TWO_FACTOR_REQUIRED:${signChallenge({ userId: user.id, email: user.email })}`
          );
        }

        return toAuthUser(user);
      },
    }),

    // OAuth providers are conditionally included based on environment variables
    // This prevents errors when OAuth credentials are not configured
    ...(isGoogleConfigured
      ? [
          GoogleProvider({
            clientId: process.env['GOOGLE_CLIENT_ID']!,
            clientSecret: process.env['GOOGLE_CLIENT_SECRET']!,
            // Google vouches for the address (`email_verified`), so a Google sign-in is linked to the
            // account that already uses it. The `signIn` callback refuses a profile where
            // `email_verified` is not exactly true (CODE-05). X and LinkedIn below do not link by
            // e-mail: NextAuth answers OAuthAccountNotLinked.
            allowDangerousEmailAccountLinking: true,
            authorization: {
              params: {
                prompt: 'consent',
                access_type: 'offline',
                response_type: 'code',
              },
            },
          }),
        ]
      : []),

    ...(isTwitterConfigured
      ? [
          TwitterProvider({
            clientId: process.env['TWITTER_CLIENT_ID']!,
            clientSecret: process.env['TWITTER_CLIENT_SECRET']!,
            version: '2.0',
            authorization: {
              params: {
                scope: 'tweet.read users.read offline.access',
              },
            },
          }),
        ]
      : []),

    ...(isLinkedInConfigured
      ? [
          LinkedInProvider({
            clientId: process.env['LINKEDIN_CLIENT_ID']!,
            clientSecret: process.env['LINKEDIN_CLIENT_SECRET']!,
            authorization: {
              params: {
                scope: 'openid profile email',
              },
            },
          }),
        ]
      : []),
  ],

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SESSION STRATEGY
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  // 7 days, renewed once a day while the person is active (D-5). `maxAge` is global in NextAuth, so
  // the shorter life of an ADMIN session is enforced by `authTime` in the jwt callback instead.
  session: {
    strategy: 'jwt',
    maxAge: 7 * 24 * 60 * 60, // 7 days
    updateAge: 24 * 60 * 60, // 24 hours
  },

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // DATABASE ADAPTER (for OAuth accounts)
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  adapter: CustomPrismaAdapter(),

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // CALLBACKS
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  callbacks: {
    /**
     * SignIn Callback - Security Check for Account Linking
     *
     * SECURITY CRITICAL: Prevents account takeover via OAuth
     * - If OAuth user exists with unverified email → REJECT (prevents takeover)
     * - User creation is handled by CustomPrismaAdapter (not here)
     * - Account linking is handled automatically by NextAuth + adapter
     */
    async signIn({
      user,
      account,
      profile,
    }: {
      user: User;
      account: Account | null;
      profile?: Profile & { email_verified?: boolean };
    }) {
      try {
        console.log('[SignIn] Provider:', account?.provider);

        if (account?.provider === 'credentials') {
          return true;
        }

        // account.provider is an OAuth provider name here
        if (account?.provider) {
          // CODE-05: Google's sign-in links to the account that already uses the address, so it
          // goes through only when Google says it verified that address. Strictly `true`: a missing
          // field, a string or a number is a refusal. X and LinkedIn do not link by e-mail, so they
          // need no such field.
          if (
            account.provider === 'google' &&
            profile?.email_verified !== true
          ) {
            console.warn(
              '[SignIn] Refused a Google profile without a verified e-mail'
            );
            return false;
          }

          // Twitter doesn't provide email - generate a placeholder email using Twitter ID
          if (!user.email && account.provider === 'twitter') {
            const twitterId = account.providerAccountId;
            user.email = `twitter_${twitterId}@twitter.placeholder`;
            console.log(
              '[SignIn] Twitter user without email, using placeholder'
            );
          }

          if (!user.email) {
            console.error('[SignIn] OAuth user has no email');
            return false;
          }

          const existingUser = await prisma.user.findUnique({
            where: { email: user.email },
            // Only what this callback reads (see lib/auth/user-select.ts).
            select: {
              id: true,
              isActive: true,
              accountStatus: true,
              role: true,
              emailVerified: true,
              image: true,
              twoFactorEnabled: true,
              accounts: { select: { id: true } }, // linked accounts
            },
          });

          console.log('[SignIn] Existing user found:', !!existingUser);

          // UB-5b: a person with no account is asked about before one is made. A linked
          // identity was resolved to its account above, so it has one. Off by default, and
          // the guard never throws.
          if (!existingUser) {
            const verdict = await guardOAuthSignup({
              provider: account.provider,
              providerAccountId: account.providerAccountId,
              email: user.email,
            });
            if (verdict.refused) {
              console.warn('[SignIn] Refused a sign-up:', verdict.ref);
              return `/login?error=${SIGNUP_BLOCKED_CODE}&${SIGNUP_REFERENCE_PARAM}=${verdict.ref}`;
            }
            if (verdict.eventRef) {
              (user as SignupProfile).signupEventRef = verdict.eventRef;
            }
          }

          // A shut account gets no session through OAuth either: banned or terminated (UB-2a),
          // or locked (a confirmed deletion, F21, or an admin suspension). Only an identity
          // proven to be that account's is told which: Google verified the address (checked
          // above), or the identity is already linked. Any other gets the answer of every
          // unlinked address, so a profile carrying someone else's address learns nothing.
          if (
            existingUser &&
            (isAccountBarred(existingUser) || !existingUser.isActive)
          ) {
            const barred = isAccountBarred(existingUser);
            console.warn(
              `[SignIn] Refused a ${barred ? 'suspended' : 'deactivated'} account`
            );
            const proven =
              account.provider === 'google' ||
              (await isLinkedTo(account, existingUser.id));
            if (!proven) return '/login?error=OAuthAccountNotLinked';
            // The identity is this account's: a suspended one gets a ticket to appeal (UB-4).
            if (barred) {
              await issueAppealTicket(existingUser.id);
              return ACCOUNT_SUSPENDED_PATH;
            }
            // The login form reads the deactivation code from the URL.
            return `/login?error=${ACCOUNT_DEACTIVATED_CODE}`;
          }

          // SECURITY: Prevent account takeover via unverified OAuth
          // Only block if:
          // 1. User exists
          // 2. Email is NOT verified
          // 3. User has NO OAuth accounts (meaning they registered with email/password)
          if (
            existingUser &&
            !existingUser.emailVerified &&
            existingUser.accounts &&
            existingUser.accounts.length === 0
          ) {
            console.error(
              `[SignIn] Prevented OAuth account takeover for unverified email, user: ${existingUser.id}`
            );
            return false; // Reject linking to unverified email/password account
          }

          // For OAuth sign-ins, auto-verify email since OAuth providers verify emails
          if (
            existingUser &&
            !existingUser.emailVerified &&
            existingUser.accounts &&
            existingUser.accounts.length > 0
          ) {
            await prisma.user.update({
              where: { id: existingUser.id },
              data: { emailVerified: new Date() },
              select: ID_ONLY_SELECT,
            });
            console.log('[SignIn] Auto-verified email for OAuth user');
          }

          // WS-20 (D-22): an account with two-factor authentication is not signed in by an OAuth
          // provider alone. The same challenge a right password gets is returned as a redirect:
          // NextAuth sends the browser there BEFORE it links the identity or makes a session, and
          // the code page ends in the credentials completion, which stamps `mfa`. Fails closed: a
          // lookup or signing error reaches the catch below and refuses the sign-in.
          const owed = await secondFactorOwner(
            account,
            existingUser,
            user.email
          );
          if (owed) {
            console.log(
              '[SignIn] Second factor required for',
              account.provider
            );
            return `/verify-2fa?token=${encodeURIComponent(signChallenge(owed))}`;
          }

          // Update profile picture from OAuth if user doesn't have one
          if (existingUser && !existingUser.image && user.image) {
            await prisma.user.update({
              where: { id: existingUser.id },
              data: { image: user.image },
              select: ID_ONLY_SELECT,
            });
            console.log('[SignIn] Updated user profile image');
          }
        }

        console.log('[SignIn] Allowing sign-in');
        return true; // Allow sign-in
      } catch (error) {
        console.error('[SignIn] Callback error:', error);
        return false;
      }
    },

    /**
     * JWT Callback - Include tier, role, and affiliate status
     *
     * Fetches fresh user data from database on initial sign-in to ensure
     * tier, role, and isAffiliate are correctly populated in the JWT token.
     *
     * Fails closed: a token without an account id is never issued and never accepted.
     */
    async jwt({ token, user, account, trigger }) {
      // Every session read after sign-in: does the token name an account, is that account still
      // live, and is this still the session it was minted for? (F21, CODE-02A; the rules are in
      // lib/auth/user-active.ts.) Outside the try below on purpose: it swallows errors and returns
      // the token, and these must escape. NextAuth turns a throw from this callback into "no
      // session" and clears the cookie, so a user who confirmed a deletion is signed out on their
      // next request.
      // WS-12b (D-18): did a lookup of this read fail? See the end of the callback.
      let lookupFailed = false;
      if (!user) {
        // A token without an account id cannot be checked against anything.
        if (typeof token.id !== 'string' || token.id === '') {
          return refuseSession(SESSION_REVOKED_CODE);
        }
        const accountState = await getSessionState(token.id);
        lookupFailed = accountState === 'error';
        const verdict = judgeSession(token, accountState);
        if (!verdict.ok) {
          return refuseSession(verdict.code);
        }
        // CODE-02C: and is this device still signed in? A token that names a device row (`sid`)
        // ends with the row: "log out this device" revokes it. A token without `sid` has no
        // device to check. Same throw, same effect: no session, a cleared cookie.
        if (typeof token.sid === 'string' && token.sid !== '') {
          // An authenticated read is what "active" means (D-21): it records the use.
          const row = await getDeviceSessionState(token.id, token.sid, {
            touch: true,
          });
          if (row === 'error') lookupFailed = true;
          const device = judgeDeviceSession(token, row);
          if (!device.ok) {
            return refuseSession(device.code);
          }
        }
        // Role and tier follow the database (within the 30 s cache window): a demotion or a PRO
        // expiry shows without a new sign-in.
        if (verdict.state) {
          token.role = verdict.state.role as UserRole;
          token.tier = verdict.state.tier as UserTier;
        }
      }

      console.log('[JWT] Trigger:', trigger, 'Has user:', !!user);

      // Initial sign-in: Fetch fresh user data from database
      // This is needed because OAuth adapter creates users without tier/role
      if (user) {
        console.log('[JWT] User ID:', user.id);

        // When the person signed in: an ADMIN session ends 12 hours after it.
        token.authTime = Math.floor(Date.now() / 1000);

        // WS-20: the proof of a completed second-factor code travels from the user object the
        // credentials completion returned. Exactly true; anything else is no proof, and a claim the
        // token carried from an earlier sign-in is not carried over.
        if (user.mfa === true) {
          token.mfa = true;
        } else {
          delete token.mfa;
        }

        // A sign-in that cannot be tied to an account is refused, never issued as a session
        // without id, tier or role (OAuth lands on /login?error=Callback, the credentials
        // request fails).
        try {
          // Always fetch fresh from the database - OAuth's own user object
          // never carries tier/role.
          const dbUser = await prisma.user.findUnique({
            where: { id: user.id },
            select: {
              id: true,
              email: true,
              name: true,
              image: true,
              tier: true,
              role: true,
              isAffiliate: true,
              sessionVersion: true,
            },
          });

          console.log('[JWT] DB user found:', !!dbUser);

          if (dbUser) {
            token.id = dbUser.id;
            token.email = dbUser.email;
            token.name = dbUser.name;
            token.image = dbUser.image;
            token.tier = dbUser.tier as UserTier;
            token.role = dbUser.role as UserRole;
            token.isAffiliate = dbUser.isAffiliate;
            token.sessionVersion = dbUser.sessionVersion;
            console.log('[JWT] Token populated from DB');
          } else {
            // Fallback: the DB lookup above found nothing (shouldn't happen
            // for a real OAuth sign-in, since the adapter creates the row
            // first) - keep whatever the user object itself carries.
            token.id = user.id;
            token.tier = ('tier' in user ? user.tier : 'FREE') as UserTier;
            token.role = ('role' in user ? user.role : 'USER') as UserRole;
            token.isAffiliate = (
              'isAffiliate' in user ? user.isAffiliate : false
            ) as boolean;
            console.log('[JWT] Token populated from user object (fallback)');
          }

          if (typeof token.id !== 'string' || token.id === '') {
            throw new Error('the account lookup gave no id');
          }
        } catch (error) {
          console.error(
            '[JWT] Sign-in refused:',
            error instanceof Error ? error.message : 'Unknown error'
          );
          throw new Error(SIGN_IN_FAILED_CODE);
        }

        // CODE-02C: this sign-in is a device. Its row id rides on the token as `sid`, so
        // revoking the row ends the token. WS-22 (D-19): at most two devices stay signed in,
        // and the least recently active one is signed out. Both steps fail closed (D-18b): a
        // sign-in whose device cannot be recorded, or limited, is refused.
        token.sid = undefined;
        let deviceId: string | undefined;
        let signedOut: EvictedDevice[] = [];
        try {
          deviceId = await startSession(user.id);
          signedOut = await enforceDeviceCap(user.id, deviceId);
        } catch (error) {
          console.error(
            '[JWT] Sign-in refused, the device session failed:',
            error instanceof Error ? error.message : 'Unknown error'
          );
          // Best effort: the row of a refused sign-in must not count against the limit.
          if (deviceId) {
            await endSession(deviceId, user.id).catch((cleanup: unknown) => {
              console.error(
                '[JWT] Could not end the device session of a refused sign-in:',
                cleanup instanceof Error ? cleanup.message : 'Unknown error'
              );
            });
          }
          throw new Error(SIGN_IN_FAILED_CODE);
        }
        token.sid = deviceId;

        // UB-4: a session ends any appeal ticket this browser still holds.
        await clearAppealTicket();

        // WS-21 (D-23): the SERVER raises the new-device alert: the login context and the language
        // of this request are read now, the history row, the alert and the e-mail follow in
        // after(). A failure here never fails or delays the sign-in. (The browser hook used to do
        // this and never ran for a mobile sign-in, a closed tab or a blocked script.)
        try {
          await scheduleSignInAlert(
            token.id as string,
            account?.provider ?? 'credentials',
            {
              signedOutDevices: signedOut.map((device) =>
                describeDevice(device.userAgent)
              ),
            }
          );
        } catch (error) {
          console.error(
            '[JWT] Could not schedule the sign-in alert:',
            error instanceof Error ? error.message : 'Unknown error'
          );
        }

        // UB-5a: note the browser of this sign-in. Runs after the response and never throws.
        await scheduleIdentityRecord(
          token.id as string,
          trigger === 'signUp' ? 'SIGNUP' : 'LOGIN'
        );
      }

      try {
        // Session update: Refresh from database (e.g., after subscription upgrade)
        if (trigger === 'update') {
          console.log('[JWT] Session update, refreshing from DB');
          const dbUser = await prisma.user.findUnique({
            where: { id: token.id as string },
            select: { tier: true, role: true, isAffiliate: true },
          });

          if (dbUser) {
            token.tier = dbUser.tier as UserTier;
            token.role = dbUser.role as UserRole;
            token.isAffiliate = dbUser.isAffiliate;
          }
        }
      } catch (error) {
        console.error('[JWT] Callback error:', error);
      }

      // WS-12b (D-18): an ADMIN whose session could not be checked is not an admin until it can
      // be. A flag, not a throw: a throw clears the cookie, which would sign the admin out on a
      // database blip. Set anew on every read.
      delete token.adminUnverified;
      if (lookupFailed && token.role === 'ADMIN') token.adminUnverified = true;

      return token;
    },

    /**
     * Session Callback - Expose tier, role, and affiliate status to client
     */
    async session({ session, token }) {
      try {
        console.log('[Session] Building session for user:', token.id);
        if (session.user) {
          session.user.id = token.id as string;
          session.user.tier = token.tier as UserTier;
          session.user.role = token.role as UserRole;
          session.user.isAffiliate = token.isAffiliate as boolean;
          // WS-20 (D-22): an ADMIN session that did not complete a second-factor code is a USER to
          // every check of the role, the eight inline admin routes included. requireAdmin() and
          // requireAdminPage() name the reason (they look the account up and ask for the proof).
          session.user.mfa = token.mfa === true;
          if (session.user.role === 'ADMIN' && !session.user.mfa) {
            session.user.role = 'USER';
          }
          // WS-12b: every check of the role, the inline ones included, sees a USER.
          if (token.adminUnverified) {
            session.user.role = 'USER';
            session.user.adminUnverified = true;
          }
        }
        console.log('[Session] Session built successfully');
        return session;
      } catch (error) {
        console.error('[Session] Callback error:', error);
        return session;
      }
    },

    /**
     * Redirect Callback - Only same-site destinations are allowed after sign-in
     * (open-redirect guard).
     *
     * Not delegated to safeCallbackUrl(): that helper refuses /login,
     * /register and /verify-2fa, which are legitimate destinations here
     * (lib/auth/errors.ts and several pages redirect to
     * /login?callbackUrl=... and /verify-2fa).
     */
    async redirect({ url, baseUrl }) {
      // A single leading slash is a path on this site. '//host' and '/\host'
      // are protocol-relative to a browser, so they are refused.
      if (url.startsWith('/') && !url.startsWith('//') && !url.includes('\\')) {
        return `${baseUrl}${url}`;
      }

      try {
        const target = new URL(url);
        const base = new URL(baseUrl);

        // Exact origin (scheme + host + port), not a string prefix:
        // 'https://davintrade.app.evil.com' must not pass for baseUrl
        // 'https://davintrade.app'.
        if (target.origin === base.origin) {
          return url;
        }

        // The app is served on both the apex and www hosts: same scheme and
        // port, host equal once a leading 'www.' is dropped.
        const withoutWww = (host: string): string =>
          host.replace(/^www\./i, '');
        if (
          target.protocol === base.protocol &&
          target.port === base.port &&
          withoutWww(target.hostname) === withoutWww(base.hostname)
        ) {
          return url;
        }

        // Preview deployments: this deployment's own hostnames only, never
        // every *.vercel.app host.
        if (process.env['VERCEL_ENV'] === 'preview') {
          const previewHosts = [
            process.env['VERCEL_URL'],
            process.env['VERCEL_BRANCH_URL'],
          ].filter((host): host is string => Boolean(host));
          if (
            target.protocol === 'https:' &&
            previewHosts.includes(target.host)
          ) {
            return url;
          }
        }

        // Local development only. The scheme check keeps
        // 'javascript://localhost/...' out.
        const runtimeNodeEnv = Reflect.get(process.env, 'NODE_ENV') as
          | string
          | undefined;
        if (
          runtimeNodeEnv !== 'production' &&
          (target.protocol === 'http:' || target.protocol === 'https:') &&
          (target.hostname === 'localhost' || target.hostname === '127.0.0.1')
        ) {
          return url;
        }
      } catch {
        // Malformed URL: fall back to baseUrl
      }
      return baseUrl;
    },
  },

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // EVENTS
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  events: {
    /**
     * CODE-02C: signing out ends the device row of the token, as "log out this device" does, so
     * the sessions list does not keep a device that is gone and a copy of the cookie stops working.
     * Never fails the sign-out: the cookie is cleared either way.
     */
    async signOut({ token }) {
      if (typeof token?.sid !== 'string' || typeof token.id !== 'string') {
        return;
      }
      try {
        await endSession(token.sid, token.id);
      } catch (error) {
        console.error(
          '[Auth] Could not end the device session on sign-out:',
          error instanceof Error ? error.message : 'Unknown error'
        );
      }
    },
  },

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // PAGES CONFIGURATION
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  pages: {
    signIn: '/login',
    error: '/login', // OAuth errors redirect to login page
  },

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SECURITY SETTINGS
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  debug: process.env.NODE_ENV === 'development',

  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // COOKIE SECURITY (explicit settings for security hardening)
  //━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  cookies: {
    sessionToken: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.session-token'
          : 'next-auth.session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        domain: COOKIE_DOMAIN,
      },
    },
    callbackUrl: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.callback-url'
          : 'next-auth.callback-url',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        domain: COOKIE_DOMAIN,
      },
    },
    csrfToken: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.csrf-token'
          : 'next-auth.csrf-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        domain: COOKIE_DOMAIN,
      },
    },
    // These three were previously left undefined, silently falling back to
    // NextAuth's own defaults (host-only, no `domain`) - state and
    // pkceCodeVerifier are exactly the cookies the OAuth callback validates,
    // so leaving them host-only is what actually produced error=Callback for
    // any user who started sign-in on the other host. Explicit here so they
    // share COOKIE_DOMAIN like the rest.
    state: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.state'
          : 'next-auth.state',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 900, // 15 minutes - matches NextAuth's own default
        domain: COOKIE_DOMAIN,
      },
    },
    pkceCodeVerifier: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.pkce.code_verifier'
          : 'next-auth.pkce.code_verifier',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 900, // 15 minutes - matches NextAuth's own default
        domain: COOKIE_DOMAIN,
      },
    },
    nonce: {
      name:
        process.env.NODE_ENV === 'production'
          ? '__Secure-next-auth.nonce'
          : 'next-auth.nonce',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: process.env.NODE_ENV === 'production',
        domain: COOKIE_DOMAIN,
      },
    },
  },
};
