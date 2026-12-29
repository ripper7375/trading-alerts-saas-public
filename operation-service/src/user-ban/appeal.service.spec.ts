/**
 * UB-4a: what a suspended person may read and send with an appeal ticket (order UB-4, section 5.1,
 * design §10). The database and Redis are in-memory fakes that really write and really roll back;
 * the row lock against a racing admin action is covered by `user-ban.pg.spec.ts`.
 */

import { HttpException } from '@nestjs/common';
import { authenticator } from 'otplib';

import {
  createFakeRedis,
  createUserBanDbFake,
  type Row,
  type UserBanDbFake,
} from '../../test/user-ban-db-fake';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import {
  encryptSecret,
  generateTOTPSecret,
} from '../two-factor/two-factor.util';

import { AppealService } from './appeal.service';

const HOUR_MS = 3_600_000;
const REF = 'BC-ABC123';
const SUBJECT = { userId: 'u1', caseId: 'case-1' };
const MESSAGE = 'I believe this was a mistake, please look again.';
const BANNED_AT = new Date('2026-12-01T10:00:00.000Z');

const originalKey = process.env['TWO_FACTOR_ENCRYPTION_KEY'];
beforeAll(() => {
  process.env['TWO_FACTOR_ENCRYPTION_KEY'] = 'test-encryption-key-not-real';
});
afterAll(() => {
  process.env['TWO_FACTOR_ENCRYPTION_KEY'] = originalKey;
});

interface Options {
  user?: Row;
  banCase?: Row;
  appeal?: Row | null;
  /** The plain authenticator secret; set it to give the account 2FA. */
  secret?: string;
}

function harness(options: Options = {}) {
  const db: UserBanDbFake = createUserBanDbFake({
    user: [
      {
        id: 'u1',
        role: 'USER',
        accountStatus: 'BANNED',
        isActive: true,
        twoFactorEnabled: options.secret !== undefined,
        twoFactorSecret: options.secret ? encryptSecret(options.secret) : null,
        ...options.user,
      },
    ],
    userBanCase: [
      {
        id: 'case-1',
        ref: REF,
        userId: 'u1',
        status: 'OPEN',
        bannedAt: BANNED_AT,
        version: 2,
        ...options.banCase,
      },
    ],
    userBanAppeal: options.appeal
      ? [
          {
            id: 'appeal-1',
            caseId: 'case-1',
            userId: 'u1',
            message: MESSAGE,
            addendum: null,
            status: 'PENDING',
            submittedAt: new Date(Date.now() - HOUR_MS),
            ...options.appeal,
          },
        ]
      : [],
  });
  const redis = createFakeRedis();
  const service = new AppealService(
    db.prisma as unknown as PrismaService,
    redis.service as unknown as RedisService
  );
  return { db, redis: redis.client, service };
}

async function refusal(promise: Promise<unknown>): Promise<{
  status: number;
  error: string;
}> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { error: string };
      return { status: error.getStatus(), error: body.error };
    }
    throw error;
  }
  throw new Error('expected a refusal');
}

const appealed = { status: 'APPEALED' };

describe('AppealService.status', () => {
  it('shows an unanswered suspension with an appeal open to it', async () => {
    const h = harness();

    await expect(h.service.status(SUBJECT)).resolves.toEqual({
      ref: REF,
      bannedAt: BANNED_AT.toISOString(),
      state: 'none',
      appealAllowed: true,
      addendumAllowed: false,
      codeRequired: false,
    });
  });

  it('asks for the authenticator code of an account with two-factor', async () => {
    const h = harness({ secret: generateTOTPSecret() });

    await expect(h.service.status(SUBJECT)).resolves.toMatchObject({
      codeRequired: true,
    });
  });

  it.each<[string, Options, string, boolean]>([
    [
      'a waiting appeal',
      { banCase: appealed, appeal: {} },
      'under_review',
      true,
    ],
    [
      'a waiting appeal older than a day',
      {
        banCase: appealed,
        appeal: { submittedAt: new Date(Date.now() - 25 * HOUR_MS) },
      },
      'under_review',
      false,
    ],
    [
      'a waiting appeal that has its addendum',
      { banCase: appealed, appeal: { addendum: 'One more thing to add.' } },
      'under_review',
      false,
    ],
    [
      'an answered appeal',
      { banCase: appealed, appeal: { status: 'REVIEWED' } },
      'kept',
      false,
    ],
    [
      'an unbanned case',
      {
        user: { accountStatus: 'ACTIVE' },
        banCase: { status: 'UNBANNED' },
      },
      'restored',
      false,
    ],
    [
      'a terminated case',
      {
        user: { accountStatus: 'TERMINATED', isActive: false },
        banCase: { status: 'TERMINATED' },
        appeal: { status: 'REVIEWED' },
      },
      'closed',
      false,
    ],
  ])('reports %s', async (_name, options, state, addendumAllowed) => {
    const h = harness(options);

    await expect(h.service.status(SUBJECT)).resolves.toMatchObject({
      state,
      appealAllowed: false,
      addendumAllowed,
    });
  });

  it.each([
    ['another user', { userId: 'u2', caseId: 'case-1' }],
    ['a case that does not exist', { userId: 'u1', caseId: 'nope' }],
  ])('refuses %s', async (_name, subject) => {
    const h = harness();

    await expect(refusal(h.service.status(subject))).resolves.toEqual({
      status: 400,
      error: 'APPEAL_INVALID',
    });
  });
});

describe('AppealService.submit', () => {
  it('files the appeal, moves the case to APPEALED and records it', async () => {
    const h = harness();

    const result = await h.service.submit(SUBJECT, {
      message: MESSAGE,
      locale: 'th',
    });

    expect(result).toMatchObject({ state: 'under_review', ref: REF });
    expect(h.db.rows('userBanAppeal')).toEqual([
      expect.objectContaining({
        caseId: 'case-1',
        userId: 'u1',
        message: MESSAGE,
        locale: 'th',
        status: 'PENDING',
      }),
    ]);
    // A new appeal is new evidence: an admin with the old page must reload.
    expect(h.db.rows('userBanCase')[0]).toMatchObject({
      status: 'APPEALED',
      version: 3,
    });
    expect(h.db.rows('userBanAuditLog')).toEqual([
      expect.objectContaining({
        caseId: 'case-1',
        actorType: 'USER',
        actorId: 'u1',
        action: 'APPEAL_SUBMITTED',
      }),
    ]);
    expect(h.db.rows('outboxEvent')).toEqual([
      expect.objectContaining({
        aggregateType: 'User',
        aggregateId: 'u1',
        eventType: 'USER_APPEAL_SUBMITTED',
        payload: { caseId: 'case-1', caseRef: REF },
      }),
    ]);
    // The words stay in the appeal row only.
    expect(
      JSON.stringify([h.db.rows('userBanAuditLog'), h.db.rows('outboxEvent')])
    ).not.toContain(MESSAGE);
  });

  it('locks the user row before it writes, as an admin action does', async () => {
    const h = harness();

    await h.service.submit(SUBJECT, { message: MESSAGE });

    const inside = h.db.log.filter((step) => step.startsWith('tx:'));
    expect(inside[0]).toBe(
      'tx:queryRaw:SELECT 1 FROM "User" WHERE "id" = ? FOR UPDATE'
    );
  });

  it('refuses a second appeal and changes nothing', async () => {
    const h = harness({ banCase: appealed, appeal: {} });

    await expect(
      refusal(h.service.submit(SUBJECT, { message: MESSAGE }))
    ).resolves.toEqual({ status: 409, error: 'APPEAL_ALREADY_FILED' });
    expect(h.db.rows('userBanAppeal')).toHaveLength(1);
    expect(h.db.rows('outboxEvent')).toEqual([]);
  });

  it.each<[string, Options]>([
    [
      'an unbanned account',
      {
        user: { accountStatus: 'ACTIVE' },
        banCase: { status: 'UNBANNED' },
      },
    ],
    [
      'a terminated account',
      {
        user: { accountStatus: 'TERMINATED' },
        banCase: { status: 'TERMINATED' },
      },
    ],
  ])('refuses an appeal for %s', async (_name, options) => {
    const h = harness(options);

    await expect(
      refusal(h.service.submit(SUBJECT, { message: MESSAGE }))
    ).resolves.toEqual({ status: 400, error: 'APPEAL_INVALID' });
    expect(h.db.rows('userBanAppeal')).toEqual([]);
  });

  it('writes all of it or nothing', async () => {
    const h = harness();
    h.db.failNext('outboxEvent.create');

    await expect(
      h.service.submit(SUBJECT, { message: MESSAGE })
    ).rejects.toThrow('forced failure');

    expect(h.db.rows('userBanAppeal')).toEqual([]);
    expect(h.db.rows('userBanCase')[0]).toMatchObject({
      status: 'OPEN',
      version: 2,
    });
  });
});

describe('AppealService.addendum', () => {
  const addendum = 'One more detail that I forgot to mention.';

  it('adds the one note to a waiting appeal, without another event', async () => {
    const h = harness({ banCase: appealed, appeal: {} });

    const result = await h.service.addendum(SUBJECT, { message: addendum });

    expect(result).toMatchObject({
      state: 'under_review',
      addendumAllowed: false,
    });
    expect(h.db.rows('userBanAppeal')[0]).toMatchObject({
      message: MESSAGE,
      addendum,
    });
    expect(h.db.rows('userBanCase')[0]).toMatchObject({ version: 3 });
    expect(h.db.rows('userBanAuditLog')).toEqual([
      expect.objectContaining({
        action: 'APPEAL_ADDENDUM',
        actorType: 'USER',
      }),
    ]);
    expect(h.db.rows('outboxEvent')).toEqual([]);
    expect(JSON.stringify(h.db.rows('userBanAuditLog'))).not.toContain(
      addendum
    );
  });

  it('refuses a second note', async () => {
    const h = harness({
      banCase: appealed,
      appeal: { addendum: 'The first note.' },
    });

    await expect(
      refusal(h.service.addendum(SUBJECT, { message: addendum }))
    ).resolves.toEqual({ status: 409, error: 'APPEAL_ALREADY_FILED' });
    expect(h.db.rows('userBanAppeal')[0]).toMatchObject({
      addendum: 'The first note.',
    });
  });

  it.each<[string, Options]>([
    ['there is no appeal', {}],
    [
      'a day has passed',
      {
        banCase: appealed,
        appeal: { submittedAt: new Date(Date.now() - 25 * HOUR_MS) },
      },
    ],
    [
      'the appeal is answered',
      { banCase: appealed, appeal: { status: 'REVIEWED' } },
    ],
  ])('refuses a note when %s', async (_name, options) => {
    const h = harness(options);

    await expect(
      refusal(h.service.addendum(SUBJECT, { message: addendum }))
    ).resolves.toEqual({ status: 400, error: 'APPEAL_INVALID' });
  });
});

describe('AppealService and two-factor', () => {
  const wrongCode = (secret: string): string =>
    authenticator.generate(secret) === '000000' ? '111111' : '000000';

  const submit = (h: ReturnType<typeof harness>, code?: string) =>
    h.service.submit(SUBJECT, { message: MESSAGE, code });

  it('refuses an appeal without the code, and counts nothing', async () => {
    const h = harness({ secret: generateTOTPSecret() });

    await expect(refusal(submit(h))).resolves.toEqual({
      status: 400,
      error: 'CODE_REQUIRED',
    });
    expect(h.redis.keys.size).toBe(0);
    expect(h.db.rows('userBanAppeal')).toEqual([]);
  });

  it('refuses a wrong code', async () => {
    const secret = generateTOTPSecret();
    const h = harness({ secret });

    await expect(refusal(submit(h, wrongCode(secret)))).resolves.toEqual({
      status: 400,
      error: 'CODE_INVALID',
    });
    expect(h.db.rows('userBanAppeal')).toEqual([]);
  });

  it('files the appeal with the right code and forgets the failures', async () => {
    const secret = generateTOTPSecret();
    const h = harness({ secret });
    await refusal(submit(h, wrongCode(secret)));

    await expect(
      submit(h, authenticator.generate(secret))
    ).resolves.toMatchObject({ state: 'under_review' });
    expect(
      [...h.redis.keys.keys()].filter((key) => key.includes('appeal'))
    ).toEqual([]);
  });

  it('takes a code once', async () => {
    const secret = generateTOTPSecret();
    const h = harness({ secret });
    const code = authenticator.generate(secret);
    await submit(h, code);

    await expect(
      refusal(
        h.service.addendum(SUBJECT, {
          message: 'One more detail that I forgot to mention.',
          code,
        })
      )
    ).resolves.toEqual({ status: 400, error: 'CODE_INVALID' });
  });

  it('asks for the code with the note too', async () => {
    const h = harness({
      secret: generateTOTPSecret(),
      banCase: appealed,
      appeal: {},
    });

    await expect(
      refusal(
        h.service.addendum(SUBJECT, {
          message: 'One more detail that I forgot to mention.',
        })
      )
    ).resolves.toEqual({ status: 400, error: 'CODE_REQUIRED' });
  });

  it('stops after five wrong codes, whatever the sixth is', async () => {
    const secret = generateTOTPSecret();
    const h = harness({ secret });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await refusal(submit(h, wrongCode(secret)));
    }

    await expect(
      refusal(submit(h, authenticator.generate(secret)))
    ).resolves.toEqual({ status: 429, error: 'APPEAL_RATE_LIMITED' });
    expect(h.db.rows('userBanAppeal')).toEqual([]);
  });

  it('spends no attempt when the appeal is not allowed anyway', async () => {
    const h = harness({
      secret: generateTOTPSecret(),
      banCase: appealed,
      appeal: {},
    });

    await expect(refusal(submit(h, '000000'))).resolves.toEqual({
      status: 409,
      error: 'APPEAL_ALREADY_FILED',
    });
    expect(h.redis.keys.size).toBe(0);
  });

  it('answers 503 and writes nothing when Redis cannot count', async () => {
    const secret = generateTOTPSecret();
    const h = harness({ secret });
    h.redis.incr = async () => {
      throw new Error('redis is down');
    };

    await expect(
      refusal(submit(h, authenticator.generate(secret)))
    ).resolves.toMatchObject({ status: 503 });
    expect(h.db.rows('userBanAppeal')).toEqual([]);
  });

  it('ignores a code for an account without two-factor', async () => {
    const h = harness();

    await expect(submit(h, '000000')).resolves.toMatchObject({
      state: 'under_review',
    });
  });
});
