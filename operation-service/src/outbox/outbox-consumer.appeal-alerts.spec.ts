/**
 * UB-4a (order UB-4, section 5.1): an appeal tells every administrator, once per case, in the app
 * and by a plain English e-mail that carries no word of the appeal. It has its own link, so the
 * alert of the ban itself does not swallow it. Nothing here touches the gate: an appeal changes
 * nothing about who may sign in.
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

const REF = 'BC-ABC123';
const APPEAL_LINK = `/admin/user-ban/${REF}?appeal=1`;

interface Row {
  userId: string;
  type: string;
  priority: string;
  title: string;
  body: string;
  link: string;
}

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

function harness(options: { existing?: Row[]; found?: boolean } = {}) {
  const notifications: Row[] = [...(options.existing ?? [])];
  const admins = [
    { id: 'admin-a', email: 'admin-a@example.com' },
    { id: 'admin-b', email: 'admin-b@example.com' },
  ];
  const prisma = {
    userBanCase: {
      findUnique: jest.fn(async () =>
        options.found === false ? null : { bannedBy: 'admin-a' }
      ),
    },
    // No such person, so no e-mail to them: outbox-consumer.case-emails.spec.ts covers those.
    user: {
      findMany: jest.fn(async () => admins),
      findUnique: jest.fn(async () => null),
    },
    notification: {
      findFirst: jest.fn(
        async ({ where }: { where: { userId: string; link: string } }) =>
          notifications.find(
            (row) => row.userId === where.userId && row.link === where.link
          ) ?? null
      ),
      create: jest.fn(async ({ data }: { data: Row }) => {
        notifications.push(data);
        return data;
      }),
    },
  };
  const redis = fakeRedis();
  const gate = { sync: jest.fn() };
  type Dependency<N extends number> = ConstructorParameters<
    typeof OutboxConsumerService
  >[N];
  const service = new OutboxConsumerService(
    prisma as unknown as Dependency<0>,
    { getClient: () => redis } as unknown as Dependency<1>,
    {} as Dependency<2>,
    {} as Dependency<3>,
    gate as unknown as BanGateService,
    { isBarred: jest.fn() } as unknown as BarredAccountsService
  );
  return { service, prisma, notifications, gate };
}

const event = (
  eventType: string,
  payload: Record<string, unknown> = { caseId: 'c1', caseRef: REF },
  id = 'evt-1'
): OutboxEventDto => ({
  id,
  aggregateType: 'User',
  aggregateId: 'u1',
  eventType,
  payload,
});

const submitted = event('USER_APPEAL_SUBMITTED');

beforeEach(() => {
  mockSend.mockReset();
  mockSend.mockResolvedValue({ success: true });
});

describe('OutboxConsumerService and appeals', () => {
  it('tells every administrator, including the one who banned', async () => {
    const h = harness();

    await expect(h.service.processEvent(submitted)).resolves.toEqual({
      status: 'processed',
    });

    expect(h.notifications).toEqual(
      ['admin-a', 'admin-b'].map((userId) =>
        expect.objectContaining({
          userId,
          type: 'SYSTEM',
          priority: 'HIGH',
          title: 'Appeal received',
          link: APPEAL_LINK,
        })
      )
    );
    expect(mockSend.mock.calls.map(([to, subject]) => [to, subject])).toEqual([
      ['admin-a@example.com', `Appeal received: case ${REF}`],
      ['admin-b@example.com', `Appeal received: case ${REF}`],
    ]);
    expect(h.gate.sync).not.toHaveBeenCalled();
  });

  it('is not swallowed by the alert of the ban', async () => {
    const h = harness({
      existing: [
        {
          userId: 'admin-b',
          type: 'SYSTEM',
          priority: 'HIGH',
          title: 'Account banned',
          body: '',
          link: `/admin/user-ban/${REF}`,
        },
      ],
    });

    await h.service.processEvent(submitted);

    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('tells once when the event is delivered again', async () => {
    const h = harness();

    await h.service.processEvent(submitted);
    await h.service.processEvent(submitted);

    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(h.notifications).toHaveLength(2);
  });

  it('delivers the event even when the e-mail fails', async () => {
    mockSend.mockRejectedValue(new Error('provider is down'));
    const h = harness();

    await expect(h.service.processEvent(submitted)).resolves.toEqual({
      status: 'processed',
    });
    expect(h.notifications).toHaveLength(2);
  });

  it.each([
    ['no case reference', {}],
    ['a case reference that is not one', { caseRef: '<script>' }],
  ])('alerts nobody for %s', async (_name, payload) => {
    const h = harness();

    await expect(
      h.service.processEvent(event('USER_APPEAL_SUBMITTED', payload))
    ).resolves.toEqual({ status: 'processed' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('alerts nobody for a case that does not exist', async () => {
    const h = harness({ found: false });

    await h.service.processEvent(submitted);

    expect(mockSend).not.toHaveBeenCalled();
  });

  it('accepts a kept suspension, which tells the administrators nothing', async () => {
    const h = harness();

    await expect(
      h.service.processEvent(event('USER_APPEAL_KEPT'))
    ).resolves.toEqual({ status: 'processed' });
    expect(mockSend).not.toHaveBeenCalled();
    expect(h.gate.sync).not.toHaveBeenCalled();
  });
});
