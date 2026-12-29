/**
 * UB-4d (order UB-4, section 5.4): the person hears about their own suspension by e-mail. Only
 * Resend is faked, so the subject, the address and the body are what would leave the service.
 *
 * Each e-mail goes once per event, after the gate, never to an address that is not the person's
 * verified own, and never says why.
 */

import { setRecipientLocaleResolver } from '../email/recipient-locale';
import type { BanGateService } from '../user-ban/ban-gate.service';
import type { BarredAccountsService } from '../user-ban/barred-accounts.service';

import type { OutboxEventDto } from './dto/outbox-event.dto';
import { OutboxConsumerService } from './outbox-consumer.service';

const mockResendSend = jest.fn();
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: { send: mockResendSend },
  })),
}));

const REF = 'BC-ABC123';
const PERSON = 'ada@example.com';

interface Person {
  email: string;
  name: string | null;
  emailVerified: Date | null;
  deletedAt: Date | null;
  accountStatus: 'ACTIVE' | 'BANNED' | 'TERMINATED';
}

const person = (extra: Partial<Person> = {}): Person => ({
  email: PERSON,
  name: 'Ada',
  emailVerified: new Date('2026-01-01'),
  deletedAt: null,
  accountStatus: 'BANNED',
  ...extra,
});

/** The least of Redis the claim needs: SET NX, GET and DEL. */
function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    set: jest.fn(async (key: string, value: string, ...args: unknown[]) => {
      if (args.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    }),
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    del: jest.fn(async (key: string) => (store.delete(key) ? 1 : 0)),
    publish: jest.fn(async () => 0),
  };
}

function harness(
  options: { user?: Person | null; caseStatus?: string; admins?: number } = {}
) {
  const calls: string[] = [];
  const user = options.user === undefined ? person() : options.user;
  const admins = Array.from({ length: options.admins ?? 0 }, (_, index) => ({
    id: `admin-${index}`,
    email: `admin-${index}@example.com`,
  }));
  const prisma = {
    userBanCase: {
      // What a real case holds, so a selected field cannot leak unnoticed.
      findUnique: jest.fn(async () => ({
        status: options.caseStatus ?? 'OPEN',
        bannedBy: null,
        summary: 'SECRET-SUMMARY',
        resolutionNote: 'SECRET-NOTE',
      })),
    },
    user: {
      findUnique: jest.fn(async () => user),
      findMany: jest.fn(async () => admins),
    },
    notification: {
      findFirst: jest.fn(async () => null),
      create: jest.fn(async () => ({})),
    },
  };
  const redis = fakeRedis();
  const sync = jest.fn(async () => {
    calls.push('sync');
  });
  mockResendSend.mockImplementation(async (message: { to: string }) => {
    calls.push(`mail:${message.to}`);
    return { data: { id: 'message-1' }, error: null };
  });
  type Dependency<N extends number> = ConstructorParameters<
    typeof OutboxConsumerService
  >[N];
  const service = new OutboxConsumerService(
    prisma as unknown as Dependency<0>,
    { getClient: () => redis } as unknown as Dependency<1>,
    {} as Dependency<2>,
    {} as Dependency<3>,
    { sync } as unknown as BanGateService,
    { isBarred: async () => false } as unknown as BarredAccountsService
  );
  return { service, prisma, redis, sync, calls };
}

const event = (
  eventType: string,
  payload: Record<string, unknown> = { caseId: 'case1', caseRef: REF },
  id = 'evt1'
): OutboxEventDto => ({
  id,
  aggregateType: 'User',
  aggregateId: 'u1',
  eventType,
  payload,
});

interface Sent {
  to: string;
  subject: string;
  html: string;
}

const sent = (): Sent[] =>
  mockResendSend.mock.calls.map(([message]) => message as Sent);
const toPerson = (): Sent[] =>
  sent().filter((message) => message.to === PERSON);

const savedEnv = { ...process.env };

beforeAll(() => {
  process.env['RESEND_API_KEY'] = 're_test_key';
  process.env['NEXTAUTH_URL'] = 'https://app.example.test';
});

afterAll(() => {
  process.env = savedEnv;
});

beforeEach(() => {
  mockResendSend.mockReset();
  setRecipientLocaleResolver(null);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

/** Event, the account it needs, and the subject of its e-mail. */
const CASES: Array<[string, Person['accountStatus'], string]> = [
  ['USER_BANNED', 'BANNED', 'Your account is suspended - DavinTrade'],
  ['USER_APPEAL_SUBMITTED', 'BANNED', 'We received your appeal - DavinTrade'],
  ['USER_APPEAL_KEPT', 'BANNED', 'We reviewed your appeal - DavinTrade'],
  ['USER_UNBANNED', 'ACTIVE', 'Your access is restored - DavinTrade'],
  ['USER_CLOSURE_NOTICE', 'TERMINATED', 'Your account is closed - DavinTrade'],
];

describe.each(CASES)('%s', (eventType, accountStatus, subject) => {
  const setup = (extra: Partial<Person> = {}) =>
    harness({ user: person({ accountStatus, ...extra }) });

  it('e-mails the person once, quoting the reference, however often it is delivered', async () => {
    const h = setup();

    await expect(h.service.processEvent(event(eventType))).resolves.toEqual({
      status: 'processed',
    });
    await h.service.processEvent(event(eventType));

    expect(toPerson()).toHaveLength(1);
    expect(toPerson()[0]!.subject).toBe(subject);
    expect(toPerson()[0]!.html).toContain(REF);
  });

  it('says nothing of why: no summary, note or reason from the case or the event', async () => {
    const h = setup();

    await h.service.processEvent(
      event(eventType, {
        caseId: 'case1',
        caseRef: REF,
        summary: 'SECRET-SUMMARY',
        note: 'SECRET-NOTE',
        reason: 'SECRET-REASON',
      })
    );

    const [message] = toPerson();
    expect(`${message!.subject}\n${message!.html}`).not.toContain('SECRET');
  });

  it.each([
    ['an unverified address', { emailVerified: null }],
    ['a deleted account', { deletedAt: new Date('2026-06-01') }],
    ['an invented X address', { email: 'twitter_42@twitter.placeholder' }],
  ])('sends nothing to %s', async (_name, extra) => {
    const h = setup(extra);

    await expect(h.service.processEvent(event(eventType))).resolves.toEqual({
      status: 'processed',
    });

    expect(sent()).toEqual([]);
  });

  it('sends nothing when the account is gone', async () => {
    const h = harness({ user: null });

    await h.service.processEvent(event(eventType));

    expect(sent()).toEqual([]);
  });

  it.each([
    ['no case reference', {}],
    ['a reference that is not one', { caseRef: '<a href=x>' }],
  ])('sends nothing for %s', async (_name, payload) => {
    const h = setup();

    await h.service.processEvent(event(eventType, payload));

    expect(sent()).toEqual([]);
  });

  it('fails the delivery when the e-mail fails, and sends it on the retry', async () => {
    const h = setup();
    mockResendSend.mockResolvedValueOnce({
      data: null,
      error: { message: 'quota' },
    });

    await expect(h.service.processEvent(event(eventType))).rejects.toThrow(
      'quota'
    );
    await expect(h.service.processEvent(event(eventType))).resolves.toEqual({
      status: 'processed',
    });

    // The refused one and the one that left.
    expect(toPerson()).toHaveLength(2);
  });

  it('writes in the language the person saved', async () => {
    const h = setup();
    setRecipientLocaleResolver(async () => ({ language: 'th' }));

    await h.service.processEvent(event(eventType));

    expect(toPerson()[0]!.subject).toMatch(/[฀-๿]/);
  });
});

describe('the order of things', () => {
  it.each(['USER_BANNED', 'USER_UNBANNED'])(
    '%s syncs the gate before the e-mail',
    async (eventType) => {
      const h = harness({
        user: person({
          accountStatus: eventType === 'USER_BANNED' ? 'BANNED' : 'ACTIVE',
        }),
      });

      await h.service.processEvent(event(eventType));

      expect(h.calls).toEqual(['sync', `mail:${PERSON}`]);
    }
  );

  it('keeps the gate synced when the e-mail cannot be sent', async () => {
    const h = harness();
    mockResendSend.mockRejectedValue(new Error('provider is down'));

    await expect(
      h.service.processEvent(event('USER_BANNED'))
    ).rejects.toThrow();

    expect(h.sync).toHaveBeenCalledWith('u1');
  });

  it('does not tell the administrators again when only the person is retried', async () => {
    const h = harness({ admins: 2 });
    let failures = 1;
    mockResendSend.mockImplementation(async (message: { to: string }) =>
      message.to === PERSON && failures-- > 0
        ? { data: null, error: { message: 'quota' } }
        : { data: { id: 'm' }, error: null }
    );

    await expect(
      h.service.processEvent(event('USER_BANNED'))
    ).rejects.toThrow();
    await h.service.processEvent(event('USER_BANNED'));

    expect(sent().filter((m) => m.to.startsWith('admin-'))).toHaveLength(2);
    expect(toPerson()).toHaveLength(2);
  });

  it('lets one delivery send, not two at once', async () => {
    const h = harness();
    mockResendSend.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { data: { id: 'm' }, error: null };
    });

    const results = await Promise.allSettled([
      h.service.processEvent(event('USER_BANNED')),
      h.service.processEvent(event('USER_BANNED')),
    ]);

    expect(toPerson()).toHaveLength(1);
    // The other is told to come back.
    expect(results.map((result) => result.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
  });

  it('sends when Redis cannot record the claim', async () => {
    const h = harness();
    h.redis.set.mockRejectedValue(new Error('redis down'));

    await h.service.processEvent(event('USER_BANNED'));

    expect(toPerson()).toHaveLength(1);
  });
});

describe('what is no longer true is not sent', () => {
  it.each(['UNBANNED', 'TERMINATED'])(
    'no "suspended" once the case is %s',
    async (caseStatus) => {
      const h = harness({ caseStatus });

      await h.service.processEvent(event('USER_BANNED'));

      expect(sent()).toEqual([]);
    }
  );

  it('still says "suspended" when the appeal came first', async () => {
    const h = harness({ caseStatus: 'APPEALED' });

    await h.service.processEvent(event('USER_BANNED'));

    expect(toPerson()).toHaveLength(1);
  });

  it.each([
    ['USER_BANNED', 'ACTIVE'],
    ['USER_APPEAL_KEPT', 'ACTIVE'],
    ['USER_APPEAL_KEPT', 'TERMINATED'],
    ['USER_UNBANNED', 'BANNED'],
    ['USER_UNBANNED', 'TERMINATED'],
    ['USER_CLOSURE_NOTICE', 'BANNED'],
    ['USER_CLOSURE_NOTICE', 'ACTIVE'],
  ] as const)('%s is not sent to a %s account', async (eventType, status) => {
    const h = harness({ user: person({ accountStatus: status }) });

    await h.service.processEvent(event(eventType));

    expect(sent()).toEqual([]);
  });

  it('sends nothing to the person on USER_TERMINATED: closure waits for the undo window', async () => {
    const h = harness({ user: person({ accountStatus: 'TERMINATED' }) });

    await h.service.processEvent(event('USER_TERMINATED'));

    expect(sent()).toEqual([]);
  });

  it('leaves the gate alone for a closure notice', async () => {
    const h = harness({ user: person({ accountStatus: 'TERMINATED' }) });

    await h.service.processEvent(event('USER_CLOSURE_NOTICE'));

    expect(h.sync).not.toHaveBeenCalled();
  });
});
