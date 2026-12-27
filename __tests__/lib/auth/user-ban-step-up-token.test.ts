/**
 * @jest-environment node
 */
/**
 * The step-up token of the User Ban actions (order UB-3, UB3-7). operation-service's
 * `user-ban/step-up.guard.ts` verifies it; both sides assert the same literals.
 */

import jwt from 'jsonwebtoken';

jest.mock('server-only', () => ({}));

import { USER_BAN_STEP_UP_HEADER } from '@/lib/admin/user-ban/types';
import {
  USER_BAN_STEP_UP_AUDIENCE,
  USER_BAN_STEP_UP_TTL_SECONDS,
  signUserBanStepUp,
} from '@/lib/auth/two-factor-token';

const SECRET = 'user-ban-step-up-test-secret';

beforeEach(() => {
  process.env['NEXTAUTH_SECRET'] = SECRET;
});

const claims = (token: string): jwt.JwtPayload =>
  jwt.verify(token, SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;

describe('signUserBanStepUp', () => {
  it('mints what the guard of operation-service accepts', () => {
    const payload = claims(signUserBanStepUp({ userId: 'admin-1' }));

    expect(payload['purpose']).toBe('user_ban_stepup');
    expect(payload.iss).toBe('davintrade-2fa');
    expect(payload.aud).toBe('operation-service:user-ban');
    expect(payload.sub).toBe('admin-1');
    expect(typeof payload.jti).toBe('string');
    expect(payload.exp! - payload.iat!).toBe(120);
  });

  it('gives every token its own jti', () => {
    const first = claims(signUserBanStepUp({ userId: 'admin-1' }));
    const second = claims(signUserBanStepUp({ userId: 'admin-1' }));
    expect(first.jti).not.toBe(second.jti);
  });

  it('shares its literals with the guard', () => {
    expect(USER_BAN_STEP_UP_AUDIENCE).toBe('operation-service:user-ban');
    expect(USER_BAN_STEP_UP_TTL_SECONDS).toBe(120);
    // The guard reads the header lower-cased, as Node gives it.
    expect(USER_BAN_STEP_UP_HEADER.toLowerCase()).toBe('x-userban-step-up');
  });

  it('refuses to mint without the secret', () => {
    delete process.env['NEXTAUTH_SECRET'];
    expect(() => signUserBanStepUp({ userId: 'admin-1' })).toThrow();
  });
});
