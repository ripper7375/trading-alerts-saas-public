import 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      email: string;
      name?: string | null;
      image?: string | null;
      tier: 'FREE' | 'PRO';
      role: 'USER' | 'ADMIN';
      isAffiliate: boolean;
      /**
       * WS-12b: an ADMIN whose session could not be checked. `role` then says 'USER', and
       * requireAdmin() / requireAdminPage() refuse before they ask the database.
       */
      adminUnverified?: boolean;
      /**
       * WS-20: this session completed a second-factor code at sign-in. An ADMIN without it is
       * reported with `role: 'USER'` and is refused by requireAdmin() / requireAdminPage().
       */
      mfa?: boolean;
    };
  }

  interface User {
    id: string;
    email: string;
    name?: string | null;
    image?: string | null;
    tier: 'FREE' | 'PRO';
    role: 'USER' | 'ADMIN';
    isAffiliate: boolean;
    emailVerified?: Date | null;
    /** WS-20: set only by the completion of a 2FA code (see completeTwoFactorSignIn). */
    mfa?: boolean;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    email: string;
    name?: string | null;
    image?: string | null;
    tier: 'FREE' | 'PRO';
    role: 'USER' | 'ADMIN';
    isAffiliate: boolean;
    /** The user's `sessionVersion` when the token was minted; a missing claim counts as 0. */
    sessionVersion?: number;
    /** Unix seconds of the sign-in; an ADMIN session ends 12 hours after it. */
    authTime?: number;
    /** The `UserSession` row of this device (CODE-02C); revoking the row ends the token. */
    sid?: string;
    /** WS-12b: set for one read when an ADMIN's lookup failed; never carried over. */
    adminUnverified?: boolean;
    /** WS-20: a second-factor code was completed for this sign-in; copied from the user, never invented. */
    mfa?: boolean;
  }
}
