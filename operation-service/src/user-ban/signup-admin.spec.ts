/**
 * UB-5c: an admin lets a refused sign-up through, or removes one block-list entry. The routes and
 * their guards are covered by `user-ban.controller.spec.ts`.
 */

import { createUserBanDbFake, type Row } from '../../test/user-ban-db-fake';
import type { PrismaService } from '../prisma/prisma.service';

import { UserBanService } from './user-ban.service';

const DAY_MS = 86_400_000;

const event = (over: Row = {}): Row => ({
  id: 'event-1',
  ref: 'SB-ABC123',
  decision: 'BLOCK',
  score: 100,
  caseIds: ['case-1', 'case-2'],
  provider: 'google',
  emailHash: 'email-hash',
  didHash: 'did-hash',
  ipHash: null,
  kid: 'k1',
  userId: null,
  status: 'OPEN',
  handledBy: null,
  handledAt: null,
  ...over,
});

const entry = (over: Row = {}): Row => ({
  id: 'entry-1',
  caseId: 'case-1',
  kind: 'DEVICE_ID',
  valueHash: 'device-hash',
  revokedAt: null,
  revokedBy: null,
  ...over,
});

function harness(events: Row[] = [event()], entries: Row[] = [entry()]) {
  const db = createUserBanDbFake({
    signupBlockEvent: events,
    blockedIdentity: entries,
    userBanCase: [
      { id: 'case-1', ref: 'BC-AAAAAA' },
      { id: 'case-2', ref: 'BC-BBBBBB' },
    ],
  });
  const unused = {} as never;
  const service = new UserBanService(
    db.prisma as unknown as PrismaService,
    unused,
    unused,
    unused,
    unused
  );
  return { db, service };
}

const allow = { signupRef: 'SB-ABC123', adminId: 'admin-1', reason: 'spoke' };
const remove = {
  entryId: 'entry-1',
  adminId: 'admin-1',
  reason: 'shared office',
  stepUpToken: 'checked-by-the-guard',
};

/** The status and body a refusal carries. */
const refusalOf = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a refusal');
    },
    (error: { getStatus(): number; getResponse(): { error: string } }) => [
      error.getStatus(),
      error.getResponse().error,
    ]
  );

describe('allow a refused sign-up', () => {
  it('writes a 7-day allowance from the record and marks it handled', async () => {
    const h = harness();
    const before = Date.now();

    const result = await h.service.allowSignup(allow);

    const [allowance] = h.db.rows('signupAllowance');
    expect(allowance).toMatchObject({
      eventId: 'event-1',
      emailHash: 'email-hash',
      didHash: 'did-hash',
      kid: 'k1',
      createdBy: 'admin-1',
    });
    const ends = (allowance!['expiresAt'] as Date).getTime();
    expect(ends - before).toBeGreaterThanOrEqual(7 * DAY_MS);
    expect(ends - Date.now()).toBeLessThanOrEqual(7 * DAY_MS);
    expect(result).toEqual({
      outcome: 'allowed',
      signupRef: 'SB-ABC123',
      expiresAt: new Date(ends).toISOString(),
    });
    expect(h.db.rows('signupBlockEvent')[0]).toMatchObject({
      status: 'ALLOWED',
      handledBy: 'admin-1',
      handledAt: expect.any(Date),
    });
  });

  it('audits it on the strongest matched case and names the others', async () => {
    const h = harness();

    await h.service.allowSignup(allow);

    expect(h.db.rows('userBanAuditLog')).toEqual([
      expect.objectContaining({
        caseId: 'case-1',
        actorType: 'ADMIN',
        actorId: 'admin-1',
        action: 'SIGNUP_ALLOWED',
        detail: {
          signupRef: 'SB-ABC123',
          reason: 'spoke',
          alsoMatched: ['BC-BBBBBB'],
        },
      }),
    ]);
    expect(JSON.stringify(h.db.rows('userBanAuditLog'))).not.toContain('hash');
  });

  it('writes no second allowance for one already allowed', async () => {
    const h = harness([event({ status: 'ALLOWED' })]);

    await expect(h.service.allowSignup(allow)).resolves.toEqual({
      outcome: 'already_allowed',
      signupRef: 'SB-ABC123',
    });
    expect(h.db.rows('signupAllowance')).toEqual([]);
    expect(h.db.rows('userBanAuditLog')).toEqual([]);
  });

  it('writes nothing when another admin handles it first', async () => {
    const h = harness();
    h.db.beforeNext('signupBlockEvent.updateMany', () => {
      h.db.rows('signupBlockEvent')[0]!['status'] = 'ALLOWED';
    });

    await expect(h.service.allowSignup(allow)).resolves.toMatchObject({
      outcome: 'already_allowed',
    });
    expect(h.db.rows('signupAllowance')).toEqual([]);
  });

  it.each<[string, Row, number, string]>([
    [
      'a sign-up that went through',
      { decision: 'REVIEW' },
      409,
      'SIGNUP_NOT_BLOCKED',
    ],
    [
      'one that is no longer open',
      { status: 'DISMISSED' },
      409,
      'SIGNUP_NOT_OPEN',
    ],
    ['one with no e-mail', { emailHash: null }, 409, 'SIGNUP_HAS_NO_EMAIL'],
    ['an unknown reference', { ref: 'SB-ZZZZZZ' }, 404, 'SIGNUP_NOT_FOUND'],
  ])('refuses %s', async (_name, over, status, code) => {
    const h = harness([event(over)]);

    await expect(refusalOf(h.service.allowSignup(allow))).resolves.toEqual([
      status,
      code,
    ]);
    expect(h.db.rows('signupAllowance')).toEqual([]);
  });

  it('keeps nothing when the audit row cannot be written', async () => {
    const h = harness();
    h.db.failNext('userBanAuditLog.create');

    await expect(h.service.allowSignup(allow)).rejects.toThrow();
    expect(h.db.rows('signupAllowance')).toEqual([]);
    expect(h.db.rows('signupBlockEvent')[0]).toMatchObject({ status: 'OPEN' });
  });
});

describe('remove one block-list entry', () => {
  it('revokes it and says why on the case, without the value', async () => {
    const h = harness([], [entry(), entry({ id: 'entry-2', kind: 'EMAIL' })]);

    await expect(h.service.removeBlockEntry(remove)).resolves.toEqual({
      outcome: 'removed',
    });

    expect(h.db.rows('blockedIdentity')).toEqual([
      expect.objectContaining({
        id: 'entry-1',
        revokedAt: expect.any(Date),
        revokedBy: 'admin-1',
      }),
      expect.objectContaining({ id: 'entry-2', revokedAt: null }),
    ]);
    expect(h.db.rows('userBanAuditLog')).toEqual([
      expect.objectContaining({
        caseId: 'case-1',
        actorId: 'admin-1',
        action: 'BLOCK_ENTRY_REMOVED',
        detail: { kind: 'DEVICE_ID', reason: 'shared office', stepUp: true },
      }),
    ]);
  });

  it('says an entry removed before is removed, and writes nothing', async () => {
    const h = harness([], [entry({ revokedAt: new Date() })]);

    await expect(h.service.removeBlockEntry(remove)).resolves.toEqual({
      outcome: 'already_removed',
    });
    expect(h.db.rows('userBanAuditLog')).toEqual([]);
  });

  it('refuses an unknown entry', async () => {
    const h = harness();

    await expect(
      refusalOf(h.service.removeBlockEntry({ ...remove, entryId: 'nope' }))
    ).resolves.toEqual([404, 'BLOCK_ENTRY_NOT_FOUND']);
  });

  it('refuses without the identity check', async () => {
    const h = harness();

    await expect(
      refusalOf(h.service.removeBlockEntry({ ...remove, stepUpToken: '' }))
    ).resolves.toEqual([401, 'STEP_UP_REQUIRED']);
    expect(h.db.rows('blockedIdentity')[0]!['revokedAt']).toBeNull();
  });
});
