/**
 * UB-3d (order UB-3, section 5.4, K8 and UB3-12): a ban tells every other administrator, once per
 * case, in the app and by a plain English e-mail. The gate is synced first, and no failure of the
 * alert fails the delivery.
 */

import { sendEmail } from '../email/email.util';
import type { BanGateService } from '../user-ban/ban-gate.service';
import type { BarredAccountsService } from '../user-ban/barred-accounts.service';

import type { OutboxEventDto } from './dto/outbox-event.dto';
import { OutboxConsumerService } from './outbox-consumer.service';

jest.mock('../email/email.util', () => ({
  ...jest.requireActual<Record<string, unknown>>('../email/email.util'),
  sendEmail: jest.fn(),
}));

const mockSend = sendEmail as jest.MockedFunction<typeof sendEmail>;

interface Admin {
  id: string;
  email: string;
  role: string;
  isActive: boolean;
  deletedAt: Date | null;
}

interface Row {
  userId: string;
  type: string;
  priority: string;
  title: string;
  body: string;
  link: string;
}

const REF = 'BC-ABC123';

const admin = (id: string, extra: Partial<Admin> = {}): Admin => ({
  id,
  email: `${id}@example.com`,
  role: 'ADMIN',
  isActive: true,
  deletedAt: null,
  ...extra,
});

/** The least of Redis the claim needs: SET NX and GET. */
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
  options: {
    bannedBy?: string | null;
    admins?: Admin[];
    existing?: Row[];
  } = {}
) {
  const calls: string[] = [];
  const admins = options.admins ?? [admin('admin-a'), admin('admin-b')];
  const notifications: Row[] = [...(options.existing ?? [])];
  const bannedBy =
    options.bannedBy === undefined ? 'admin-a' : options.bannedBy;

  const prisma = {
    userBanCase: {
      findUnique: jest.fn(async ({ where }: { where: { ref: string } }) => {
        calls.push('case');
        return where.ref === REF ? { bannedBy } : null;
      }),
    },
    user: {
      // Applies the filter the way the database would.
      findMany: jest.fn(
        async ({ where }: { where: Record<string, unknown> }) => {
          calls.push('admins');
          const not = (where['id'] as { not?: string } | undefined)?.not;
          return admins
            .filter(
              (a) =>
                a.role === where['role'] &&
                (where['isActive'] === undefined ||
                  a.isActive === where['isActive']) &&
                (where['deletedAt'] === undefined ||
                  a.deletedAt === where['deletedAt']) &&
                a.id !== not
            )
            .map(({ id, email }) => ({ id, email }));
        }
      ),
      findUnique: jest.fn(),
    },
    notification: {
      findFirst: jest.fn(
        async ({ where }: { where: { userId: string; link: string } }) =>
          notifications.find(
            (n) => n.userId === where.userId && n.link === where.link
          ) ?? null
      ),
      create: jest.fn(async ({ data }: { data: Row }) => {
        notifications.push(data);
        return data;
      }),
    },
  };
  const redis = fakeRedis();
  const sync = jest.fn(async () => {
    calls.push('sync');
  });
  const service = new OutboxConsumerService(
    prisma as unknown as ConstructorParameters<typeof OutboxConsumerService>[0],
    { getClient: () => redis } as unknown as ConstructorParameters<
      typeof OutboxConsumerService
    >[1],
    {} as ConstructorParameters<typeof OutboxConsumerService>[2],
    {} as ConstructorParameters<typeof OutboxConsumerService>[3],
    { sync } as unknown as BanGateService,
    { isBarred: async () => false } as unknown as BarredAccountsService
  );
  return { service, prisma, redis, sync, notifications, calls };
}

const event = (
  id = 'evt1',
  payload: Record<string, unknown> = { caseId: 'case1', caseRef: REF }
): OutboxEventDto => ({
  id,
  aggregateType: 'User',
  aggregateId: 'banned-user-1',
  eventType: 'USER_BANNED',
  payload,
});

const sentTo = (): string[] => mockSend.mock.calls.map(([to]) => to);

const savedUrl = process.env['NEXTAUTH_URL'];

beforeEach(() => {
  jest.clearAllMocks();
  mockSend.mockResolvedValue({ success: true });
  process.env['NEXTAUTH_URL'] = 'https://app.example.com/';
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterAll(() => {
  process.env['NEXTAUTH_URL'] = savedUrl;
});

describe('a ban alerts the other administrators', () => {
  it('syncs the gate before anything else', async () => {
    const h = harness();

    await h.service.processEvent(event());

    expect(h.calls[0]).toBe('sync');
    expect(h.sync).toHaveBeenCalledWith('banned-user-1');
  });

  it('writes one SYSTEM, HIGH notification for each other admin, linked to the case', async () => {
    const h = harness({
      admins: [admin('admin-a'), admin('admin-b'), admin('admin-c')],
    });

    await expect(h.service.processEvent(event())).resolves.toEqual({
      status: 'processed',
    });

    expect(h.notifications.map((n) => n.userId).sort()).toEqual([
      'admin-b',
      'admin-c',
    ]);
    for (const row of h.notifications) {
      expect(row).toMatchObject({
        type: 'SYSTEM',
        priority: 'HIGH',
        link: `/admin/user-ban/${REF}`,
      });
      expect(row.body).toContain(REF);
    }
  });

  it('sends one plain English e-mail to each other admin, with the case and the link only', async () => {
    const h = harness();

    await h.service.processEvent(event());

    expect(sentTo()).toEqual(['admin-b@example.com']);
    const [, subject, html] = mockSend.mock.calls[0]!;
    expect(subject).toContain(REF);
    expect(html).toContain(
      `href="https://app.example.com/admin/user-ban/${REF}"`
    );
    expect(html).not.toContain('banned-user-1');
    expect(html).not.toContain('@example.com');
  });

  it('tells every admin of a ban no admin made', async () => {
    const h = harness({ bannedBy: null });

    await h.service.processEvent(event());

    expect(sentTo().sort()).toEqual([
      'admin-a@example.com',
      'admin-b@example.com',
    ]);
  });

  it('leaves out accounts that are not working administrators', async () => {
    const h = harness({
      bannedBy: null,
      admins: [
        admin('admin-a'),
        admin('admin-off', { isActive: false }),
        admin('admin-gone', { deletedAt: new Date() }),
        admin('user', { role: 'USER' }),
      ],
    });

    await h.service.processEvent(event());

    expect(sentTo()).toEqual(['admin-a@example.com']);
  });

  it.each(['USER_UNBANNED', 'USER_TERMINATED'])(
    '%s alerts nobody',
    async (eventType) => {
      const h = harness();

      await h.service.processEvent({ ...event(), eventType });

      expect(mockSend).not.toHaveBeenCalled();
      expect(h.notifications).toEqual([]);
    }
  );

  it('sends the alert once when the event is delivered again', async () => {
    const h = harness();

    await h.service.processEvent(event());
    await h.service.processEvent(event());

    expect(h.sync).toHaveBeenCalledTimes(2);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(h.notifications).toHaveLength(1);
  });

  it('is de-duplicated per case, whatever the event is', async () => {
    const h = harness({
      existing: [
        {
          userId: 'admin-b',
          type: 'SYSTEM',
          priority: 'HIGH',
          title: 'x',
          body: 'x',
          link: `/admin/user-ban/${REF}`,
        },
      ],
    });

    await h.service.processEvent(event('evt2'));

    expect(mockSend).not.toHaveBeenCalled();
    expect(h.notifications).toHaveLength(1);
  });

  it('lets one delivery of an event alert, not two at once', async () => {
    const h = harness();
    // Both would pass the per-case look-up before either has written: only the claim stops them.
    h.prisma.notification.findFirst.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return null;
    });

    await Promise.all([
      h.service.processEvent(event()),
      h.service.processEvent(event()),
    ]);

    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(h.notifications).toHaveLength(1);
  });

  it('alerts when the claim cannot be recorded', async () => {
    const h = harness();
    h.redis.set.mockRejectedValue(new Error('redis down'));

    await h.service.processEvent(event());

    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(h.notifications).toHaveLength(1);
  });

  it.each([
    ['is refused', async () => ({ success: false, error: 'quota' })],
    [
      'throws',
      async () => {
        throw new Error('resend down');
      },
    ],
  ])('still processes the event when the e-mail %s', async (_name, fail) => {
    const h = harness({
      admins: [admin('admin-a'), admin('admin-b'), admin('admin-c')],
    });
    mockSend.mockImplementation(fail as typeof sendEmail);

    await expect(h.service.processEvent(event())).resolves.toEqual({
      status: 'processed',
    });

    // the second admin is told whatever happened to the first one's e-mail
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(h.notifications).toHaveLength(2);
  });

  it('still e-mails when the notification cannot be written', async () => {
    const h = harness();
    h.prisma.notification.create.mockRejectedValue(new Error('db'));

    await expect(h.service.processEvent(event())).resolves.toEqual({
      status: 'processed',
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('still processes the event when the case cannot be read, and lets a later delivery try', async () => {
    const h = harness();
    h.prisma.userBanCase.findUnique.mockRejectedValueOnce(new Error('db'));

    await expect(h.service.processEvent(event())).resolves.toEqual({
      status: 'processed',
    });
    expect(mockSend).not.toHaveBeenCalled();

    await h.service.processEvent(event());
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no case reference', {}],
    ['a reference that is not one', { caseRef: '<a href=x>' }],
  ])('alerts nobody for %s', async (_name, payload) => {
    const h = harness();
    // whatever a look-up would find
    h.prisma.userBanCase.findUnique.mockResolvedValue({ bannedBy: null });

    await expect(
      h.service.processEvent(event('evt1', payload))
    ).resolves.toEqual({ status: 'processed' });

    expect(mockSend).not.toHaveBeenCalled();
    expect(h.notifications).toEqual([]);
  });

  it('alerts nobody when the gate cannot be synced', async () => {
    const h = harness();
    h.sync.mockRejectedValue(new Error('redis down'));

    await expect(h.service.processEvent(event())).rejects.toThrow('redis down');

    expect(mockSend).not.toHaveBeenCalled();
    expect(h.notifications).toEqual([]);
    expect(h.redis.store.size).toBe(0);
  });

  it('answers the publisher in time when the mail service hangs', async () => {
    jest.useFakeTimers();
    try {
      const h = harness();
      mockSend.mockImplementation(() => new Promise(() => undefined));
      let answer: unknown;
      const delivery = h.service.processEvent(event()).then((result) => {
        answer = result;
      });

      // money-service's publisher gives up after 15 s
      await jest.advanceTimersByTimeAsync(10_000);

      expect(answer).toEqual({ status: 'processed' });
      await delivery;
    } finally {
      jest.useRealTimers();
    }
  });
});
