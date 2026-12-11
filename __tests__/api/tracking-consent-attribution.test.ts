/**
 * @jest-environment node
 */
/**
 * TA-T3: what POST /api/tracking/consent does beyond its cookies. Accept records the session in
 * `<MARKETING_DB>` after the response; a withdrawal sets the retry tombstone and records itself,
 * only when the browser still had a visitor token. Neither may fail the choice.
 */
const mockAfter: (() => unknown)[] = [];

jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (task: () => unknown) => {
    mockAfter.push(task);
  },
}));
jest.mock('@/lib/rate-limit', () => ({ checkRateLimit: jest.fn() }));
jest.mock('@/lib/auth/auth-throttle', () => ({
  clientIp: jest.fn(() => '203.0.113.7'),
}));
jest.mock('@/lib/auth/session', () => ({ getSession: jest.fn() }));
jest.mock('@/lib/tracking/server/marketing-db', () => ({
  recordConsent: jest.fn(),
  describeDbError: () => 'db error',
}));
jest.mock('@/lib/tracking/server/capi', () => ({
  ...jest.requireActual('@/lib/tracking/server/capi'),
  markWithdrawn: jest.fn(),
  clearWithdrawal: jest.fn(),
  isWithdrawn: jest.fn(),
}));

import { createHash } from 'crypto';

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/tracking/consent/route';
import { getSession } from '@/lib/auth/session';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  clearWithdrawal,
  isWithdrawn,
  markWithdrawn,
} from '@/lib/tracking/server/capi';
import { recordConsent } from '@/lib/tracking/server/marketing-db';

const VISITOR = '3f2b8c1a-9d7e-4a52-bc0f-6e1d2a9b7c44';

function post(
  body: unknown,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest('http://localhost:3000/api/tracking/consent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function runAfter(): Promise<void> {
  for (const task of mockAfter.splice(0)) await task();
}

function tokenOf(response: Response): string {
  const line = response.headers
    .getSetCookie()
    .find((c) => c.startsWith('dt_vt='))!;
  return line.split(';')[0]!.slice('dt_vt='.length);
}

const ACCEPT = {
  choice: 'accept',
  version: 'v1',
  context: {
    path: '/terminal-ads',
    landingPath: '/th/terminal-ads?utm_source=x#top',
    locale: 'th',
    utm_source: 'meta',
    utm_campaign: 'c\u00001',
    fbclid: 'IwAR1',
    fbc: 'fb.1.1700000000000.IwAR1',
    email: 'jane@example.com',
    externalIdHash: 'f'.repeat(64),
  },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockAfter.length = 0;
  (checkRateLimit as jest.Mock).mockResolvedValue({ success: true });
  (getSession as jest.Mock).mockResolvedValue(null);
  (recordConsent as jest.Mock).mockResolvedValue(true);
  (isWithdrawn as jest.Mock).mockResolvedValue(false);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('accept', () => {
  it('records the session after the response, with only the known fields', async () => {
    const response = await POST(post(ACCEPT, { 'x-vercel-ip-country': 'TH' }));

    expect(response.status).toBe(200);
    expect(recordConsent).not.toHaveBeenCalled();
    await runAfter();

    expect(recordConsent).toHaveBeenCalledWith({
      visitorToken: tokenOf(response),
      consentMarketing: true,
      consentVersion: 'v1',
      sourceDomain: 'davintrade.app',
      landingPath: '/th/terminal-ads',
      landingKind: 'terminal-ads',
      locale: 'th',
      countryCode: 'TH',
      utm_source: 'meta',
      utm_campaign: 'c1',
      fbclid: 'IwAR1',
      fbc: 'fb.1.1700000000000.IwAR1',
    });
    expect(markWithdrawn).not.toHaveBeenCalled();
  });

  it('adds the hash of a signed-in user id, never the id', async () => {
    (getSession as jest.Mock).mockResolvedValue({ user: { id: 'user-1' } });

    await POST(post(ACCEPT));
    await runAfter();

    const payload = (recordConsent as jest.Mock).mock.calls[0][0];
    expect(payload.externalIdHash).toBe(
      createHash('sha256').update('user-1').digest('hex')
    );
    expect(JSON.stringify(payload)).not.toContain('user-1');
  });

  it('records a session even from a body with no context', async () => {
    await POST(post({ choice: 'accept', version: 'v1' }));
    await runAfter();

    expect(recordConsent).toHaveBeenCalledWith(
      expect.objectContaining({ landingPath: '/', locale: 'en-US' })
    );
  });

  it('lifts an earlier withdrawal of the same token before answering', async () => {
    await POST(post(ACCEPT, { cookie: `dt_vt=${VISITOR}` }));

    expect(clearWithdrawal).toHaveBeenCalledWith(VISITOR);
  });

  it('records nothing when the visitor withdrew before the write ran', async () => {
    await POST(post(ACCEPT));
    (isWithdrawn as jest.Mock).mockResolvedValue(true);
    await runAfter();

    expect(recordConsent).not.toHaveBeenCalled();
  });

  it('still succeeds when the database and Redis fail', async () => {
    (recordConsent as jest.Mock).mockRejectedValue(new Error('down'));
    (clearWithdrawal as jest.Mock).mockRejectedValue(new Error('down'));
    (isWithdrawn as jest.Mock).mockRejectedValue(new Error('down'));

    const response = await POST(post(ACCEPT, { cookie: `dt_vt=${VISITOR}` }));

    expect(response.status).toBe(200);
    await expect(runAfter()).resolves.toBeUndefined();
    expect(recordConsent).toHaveBeenCalled();
  });
});

describe('reject and withdrawal', () => {
  const REJECT = { choice: 'reject', version: 'v1' };

  it('with a visitor token: tombstones it, records the withdrawal and deletes it', async () => {
    const response = await POST(post(REJECT, { cookie: `dt_vt=${VISITOR}` }));

    expect(markWithdrawn).toHaveBeenCalledWith(VISITOR);
    await runAfter();
    expect(recordConsent).toHaveBeenCalledWith({
      visitorToken: VISITOR,
      consentMarketing: false,
      consentVersion: 'v1',
      sourceDomain: 'davintrade.app',
    });
    expect(tokenOf(response)).toBe('');
  });

  it('without one: stores nothing at all', async () => {
    await POST(post(REJECT));
    await runAfter();

    expect(markWithdrawn).not.toHaveBeenCalled();
    expect(recordConsent).not.toHaveBeenCalled();
    expect(getSession).not.toHaveBeenCalled();
  });

  it('ignores a malformed token', async () => {
    await POST(post(REJECT, { cookie: 'dt_vt=short' }));
    await runAfter();

    expect(markWithdrawn).not.toHaveBeenCalled();
    expect(recordConsent).not.toHaveBeenCalled();
  });

  it('still succeeds when Redis fails', async () => {
    (markWithdrawn as jest.Mock).mockRejectedValue(new Error('down'));

    const response = await POST(post(REJECT, { cookie: `dt_vt=${VISITOR}` }));

    expect(response.status).toBe(200);
    await runAfter();
    expect(recordConsent).toHaveBeenCalled();
  });
});
