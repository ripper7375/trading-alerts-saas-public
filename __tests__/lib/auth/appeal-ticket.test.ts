/**
 * @jest-environment node
 */
/**
 * UB-4c: the appeal ticket the web app signs for a suspended account (lib/auth/appeal-ticket.ts).
 * The other side of the contract is operation-service/src/user-ban/appeal-ticket.guard.ts.
 */
import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';

import { parseKeyring } from '@trading-alerts/types/user-ban-server';
import jwt, { type JwtPayload } from 'jsonwebtoken';

const mockCookieSet = jest.fn();
jest.mock('next/headers', () => ({
  cookies: async () => ({ set: (...a: unknown[]) => mockCookieSet(...a) }),
}));

const mockCaseFindFirst = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    userBanCase: { findFirst: (...a: unknown[]) => mockCaseFindFirst(...a) },
  },
}));

import {
  APPEAL_COOKIE_NAME,
  APPEAL_COOKIE_PATH,
  APPEAL_TICKET_AUDIENCE,
  APPEAL_TICKET_HEADER,
  APPEAL_TICKET_ISSUER,
  APPEAL_TICKET_TTL_SECONDS,
  appealsAvailable,
  clearAppealTicket,
  issueAppealTicket,
} from '@/lib/auth/appeal-ticket';

const MASTER = randomBytes(32).toString('base64');
const KEYRING = JSON.stringify({ active: 'k1', keys: { k1: MASTER } });
const originalEnv = process.env['UB_KEYRING'];

const logged: unknown[][] = [];
beforeEach(() => {
  process.env['UB_KEYRING'] = KEYRING;
  mockCookieSet.mockReset();
  mockCaseFindFirst.mockReset();
  mockCaseFindFirst.mockResolvedValue({ id: 'case-1' });
  logged.length = 0;
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
  }
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  if (originalEnv === undefined) delete process.env['UB_KEYRING'];
  else process.env['UB_KEYRING'] = originalEnv;
});

function issued(): { token: string; options: Record<string, unknown> } {
  expect(mockCookieSet).toHaveBeenCalledTimes(1);
  const [name, token, options] = mockCookieSet.mock.calls[0] as [
    string,
    string,
    Record<string, unknown>,
  ];
  expect(name).toBe('dt_appeal');
  return { token, options };
}

describe('issueAppealTicket', () => {
  it('looks for the case that is still open for that account, newest first', async () => {
    await issueAppealTicket('user-1');

    expect(mockCaseFindFirst).toHaveBeenCalledWith({
      where: { userId: 'user-1', status: { not: 'UNBANNED' } },
      orderBy: { bannedAt: 'desc' },
      select: { id: true },
    });
  });

  it('signs a ticket the service accepts: HS256, the ticket key, kid, sub, case, iss, aud, 30 minutes, jti', async () => {
    await issueAppealTicket('user-1');

    const { token } = issued();
    const header = jwt.decode(token, { complete: true })?.header;
    expect(header).toMatchObject({ alg: 'HS256', kid: 'k1' });
    const key = parseKeyring({ UB_KEYRING: KEYRING }).derive('ticket', 'k1');
    const claims = jwt.verify(token, key, {
      algorithms: ['HS256'],
      issuer: 'davintrade-web',
      audience: 'davintrade:ban-appeal',
    }) as JwtPayload;
    expect(claims.sub).toBe('user-1');
    expect(claims['case']).toBe('case-1');
    expect(claims.jti).toEqual(expect.any(String));
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(1800);
  });

  it('gives two tickets two ids', async () => {
    await issueAppealTicket('user-1');
    await issueAppealTicket('user-1');

    const ids = mockCookieSet.mock.calls.map(
      (call) => (jwt.decode(call[1] as string) as JwtPayload).jti
    );
    expect(new Set(ids).size).toBe(2);
  });

  it('keeps the cookie from scripts and from other sites, and for the appeal routes only', async () => {
    await issueAppealTicket('user-1');

    expect(issued().options).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'strict',
      path: '/api/account/ban',
      maxAge: 1800,
    });
  });

  it('is Secure in production', async () => {
    const env = process.env as Record<string, string | undefined>;
    const before = env['NODE_ENV'];
    env['NODE_ENV'] = 'production';
    try {
      await issueAppealTicket('user-1');
    } finally {
      env['NODE_ENV'] = before;
    }

    expect(issued().options).toMatchObject({ secure: true });
  });

  it('issues nothing when the account has no case', async () => {
    mockCaseFindFirst.mockResolvedValue(null);

    await expect(issueAppealTicket('user-1')).resolves.toBeUndefined();

    expect(mockCookieSet).not.toHaveBeenCalled();
  });

  it.each([
    ['not set', undefined],
    ['empty', ''],
    ['not JSON', `not-json ${MASTER}`],
    ['the wrong shape', JSON.stringify({ keys: { k1: MASTER } })],
    ['a short key', JSON.stringify({ active: 'k1', keys: { k1: 'c2hvcnQ=' } })],
  ])(
    'never throws and never logs the key when UB_KEYRING is %s',
    async (_name, value) => {
      if (value === undefined) delete process.env['UB_KEYRING'];
      else process.env['UB_KEYRING'] = value;

      await expect(issueAppealTicket('user-1')).resolves.toBeUndefined();

      expect(mockCookieSet).not.toHaveBeenCalled();
      const text = JSON.stringify(
        logged.map((args) =>
          args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : a))
        )
      );
      expect(text).not.toContain(MASTER);
      expect(text).not.toContain('c2hvcnQ=');
      expect(logged.length).toBeGreaterThan(0);
    }
  );

  it('never throws when the database or the cookie store fails, and logs no message text', async () => {
    mockCaseFindFirst.mockRejectedValue(new Error('secret-detail-1'));
    await expect(issueAppealTicket('user-1')).resolves.toBeUndefined();

    mockCaseFindFirst.mockResolvedValue({ id: 'case-1' });
    mockCookieSet.mockImplementation(() => {
      throw new Error('secret-detail-2');
    });
    await expect(issueAppealTicket('user-1')).resolves.toBeUndefined();

    expect(JSON.stringify(logged)).not.toContain('secret-detail');
  });
});

describe('clearAppealTicket', () => {
  it('expires the cookie on the same path', async () => {
    await clearAppealTicket();

    expect(mockCookieSet).toHaveBeenCalledWith('dt_appeal', '', {
      httpOnly: true,
      secure: false,
      sameSite: 'strict',
      path: '/api/account/ban',
      maxAge: 0,
    });
  });

  it('never throws where cookies are read-only', async () => {
    mockCookieSet.mockImplementation(() => {
      throw new Error('Cookies can only be modified in a Route Handler');
    });

    await expect(clearAppealTicket()).resolves.toBeUndefined();
  });
});

describe('appealsAvailable', () => {
  it('is true with a good key ring', () => {
    expect(appealsAvailable()).toBe(true);
  });

  it.each([undefined, '', '{', '{"active":"k9","keys":{}}'])(
    'is false with UB_KEYRING %p',
    (value) => {
      if (value === undefined) delete process.env['UB_KEYRING'];
      else process.env['UB_KEYRING'] = value;

      expect(appealsAvailable()).toBe(false);
    }
  );
});

describe('the contract with operation-service', () => {
  const guard = fs.readFileSync(
    path.join(
      process.cwd(),
      'operation-service/src/user-ban/appeal-ticket.guard.ts'
    ),
    'utf8'
  );

  it('uses the issuer, audience, header and lifetime the guard reads', () => {
    expect(guard).toContain(`'${APPEAL_TICKET_ISSUER}'`);
    expect(guard).toContain(`'${APPEAL_TICKET_AUDIENCE}'`);
    expect(guard).toContain(`'${APPEAL_TICKET_HEADER.toLowerCase()}'`);
    expect(guard).toContain('30 * 60');
    expect(APPEAL_TICKET_TTL_SECONDS).toBe(30 * 60);
    expect(guard).toContain("derive('ticket'");
    expect(APPEAL_COOKIE_NAME).toBe('dt_appeal');
    expect(APPEAL_COOKIE_PATH).toBe('/api/account/ban');
  });
});
