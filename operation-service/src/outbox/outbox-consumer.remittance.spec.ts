import { InternalServerErrorException } from '@nestjs/common';

import {
  getRemittanceEmailTemplate,
  sendRemittanceEmail,
} from '../email/remittance-email.util';
import { DEFAULT_EMAIL_LOCALE } from '../email/i18n';
import { OutboxEventDto } from './dto/outbox-event.dto';
import { OutboxConsumerService } from './outbox-consumer.service';
import { remittanceNoticeOf } from './remittance-notices';

jest.mock('../email/remittance-email.util', () => ({
  ...jest.requireActual<object>('../email/remittance-email.util'),
  sendRemittanceEmail: jest.fn(),
}));

const mockSend = sendRemittanceEmail as jest.MockedFunction<
  typeof sendRemittanceEmail
>;

const REFERENCE = 'RMT-PH-20270102-7K3QZ9';
const FUTURE = '2099-01-15T08:30:00.000Z';
const PAST = '2020-01-15T08:30:00.000Z';

/** One usable payload of each event, as money-service is to emit it. */
const PAYLOADS: Record<string, Record<string, unknown>> = {
  REMITTANCE_ORDER_CONFIRMED: {
    reference: REFERENCE,
    priceUsd: 20,
    durationDays: 30,
    expiresAt: FUTURE,
  },
  REMITTANCE_RENEWAL_REMINDER: {
    priceUsd: 20,
    durationDays: 30,
    expiresAt: FUTURE,
  },
  REMITTANCE_PROVISIONAL_NOTICE: {
    reference: REFERENCE,
    provisionalUntil: FUTURE,
  },
  REMITTANCE_ACCESS_REVOKED: { reference: REFERENCE },
  REMITTANCE_AGENT_NEW_PROOF: {
    reference: REFERENCE,
    slaDeadlineAt: FUTURE,
  },
  REMITTANCE_AGENT_SLA_WARNING: {
    reference: REFERENCE,
    slaDeadlineAt: FUTURE,
    level: 'FINAL',
  },
  REMITTANCE_AGENT_AUTO_PAUSED: { reference: REFERENCE },
  REMITTANCE_ADMIN_URGENT: { reference: REFERENCE },
};

const EVENT_TYPES = Object.keys(PAYLOADS);

let sequence = 0;
function makeEvent(
  eventType: string,
  payload: Record<string, unknown>
): OutboxEventDto {
  sequence += 1;
  return {
    id: `evt_remit_${sequence}`,
    eventType,
    aggregateType: 'User',
    aggregateId: 'user_recipient',
    payload,
    createdAt: new Date().toISOString(),
  } as unknown as OutboxEventDto;
}

describe('OutboxConsumerService: Remittance Agent events (M2b)', () => {
  let findUnique: jest.Mock;
  let isBarred: jest.Mock;
  let claims: Map<string, string>;
  let service: OutboxConsumerService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    claims = new Map();
    const client = {
      set: jest.fn((key: string, value: string, ...options: unknown[]) => {
        if (options.includes('NX') && claims.has(key)) {
          return Promise.resolve(null);
        }
        claims.set(key, value);
        return Promise.resolve('OK');
      }),
      get: jest.fn((key: string) => Promise.resolve(claims.get(key) ?? null)),
      del: jest.fn((key: string) => {
        claims.delete(key);
        return Promise.resolve(1);
      }),
      publish: jest.fn(() => Promise.resolve(0)),
    };
    findUnique = jest
      .fn()
      .mockResolvedValue({ email: 'ada@example.com', name: 'Ada' });
    isBarred = jest.fn().mockResolvedValue(false);
    mockSend.mockResolvedValue({ success: true });
    type Deps = ConstructorParameters<typeof OutboxConsumerService>;
    service = new OutboxConsumerService(
      { user: { findUnique } } as unknown as Deps[0],
      { getClient: () => client } as unknown as Deps[1],
      {} as unknown as Deps[2],
      {} as unknown as Deps[3],
      undefined,
      { isBarred } as unknown as Deps[5]
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(EVENT_TYPES)(
    'sends %s to the user named by aggregateId',
    async (eventType) => {
      const result = await service.processEvent(
        makeEvent(eventType, PAYLOADS[eventType]!)
      );

      expect(result).toEqual({ status: 'processed' });
      expect(findUnique).toHaveBeenCalledWith({
        where: { id: 'user_recipient' },
        select: { email: true, name: true },
      });
      expect(mockSend).toHaveBeenCalledWith(
        'ada@example.com',
        'Ada',
        expect.objectContaining({ type: eventType })
      );
    }
  );

  it.each([
    ['REMITTANCE_ORDER_CONFIRMED', { reference: 'RMT-1' }],
    ['REMITTANCE_ORDER_CONFIRMED', { priceUsd: 0 }],
    ['REMITTANCE_ORDER_CONFIRMED', { priceUsd: '20' }],
    ['REMITTANCE_ORDER_CONFIRMED', { durationDays: 30.5 }],
    ['REMITTANCE_ORDER_CONFIRMED', { expiresAt: 'soon' }],
    ['REMITTANCE_RENEWAL_REMINDER', { priceUsd: undefined }],
    ['REMITTANCE_RENEWAL_REMINDER', { durationDays: 0 }],
    ['REMITTANCE_PROVISIONAL_NOTICE', { provisionalUntil: null }],
    ['REMITTANCE_ACCESS_REVOKED', { reference: '<a href=x>' }],
    ['REMITTANCE_AGENT_NEW_PROOF', { slaDeadlineAt: undefined }],
    ['REMITTANCE_AGENT_SLA_WARNING', { level: 'LAST' }],
    ['REMITTANCE_ADMIN_URGENT', { reference: undefined }],
  ])('skips %s with an unusable payload (%j)', async (eventType, broken) => {
    const result = await service.processEvent(
      makeEvent(eventType, { ...PAYLOADS[eventType]!, ...broken })
    );

    expect(result).toEqual({ status: 'skipped', reason: 'invalid-payload' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('sends the pause notice without a reference when there is none', async () => {
    await service.processEvent(makeEvent('REMITTANCE_AGENT_AUTO_PAUSED', {}));

    expect(mockSend).toHaveBeenCalledWith('ada@example.com', 'Ada', {
      type: 'REMITTANCE_AGENT_AUTO_PAUSED',
      reference: null,
    });
  });

  it.each([
    ['REMITTANCE_RENEWAL_REMINDER', 'expiresAt'],
    ['REMITTANCE_PROVISIONAL_NOTICE', 'provisionalUntil'],
    ['REMITTANCE_AGENT_NEW_PROOF', 'slaDeadlineAt'],
    ['REMITTANCE_AGENT_SLA_WARNING', 'slaDeadlineAt'],
  ])('skips %s delivered after its date', async (eventType, key) => {
    const result = await service.processEvent(
      makeEvent(eventType, { ...PAYLOADS[eventType]!, [key]: PAST })
    );

    expect(result).toEqual({ status: 'skipped', reason: 'stale-notice' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('still sends a confirmation delivered late', async () => {
    const result = await service.processEvent(
      makeEvent('REMITTANCE_ORDER_CONFIRMED', {
        ...PAYLOADS['REMITTANCE_ORDER_CONFIRMED']!,
        expiresAt: PAST,
      })
    );

    expect(result).toEqual({ status: 'processed' });
  });

  it.each(['REMITTANCE_RENEWAL_REMINDER', 'REMITTANCE_AGENT_SLA_WARNING'])(
    'sends no %s to a barred account',
    async (eventType) => {
      isBarred.mockResolvedValue(true);

      const result = await service.processEvent(
        makeEvent(eventType, PAYLOADS[eventType]!)
      );

      expect(result).toEqual({
        status: 'skipped',
        reason: 'account-not-active',
      });
      expect(mockSend).not.toHaveBeenCalled();
    }
  );

  it('still tells a barred account that its pass was withdrawn', async () => {
    isBarred.mockResolvedValue(true);

    const result = await service.processEvent(
      makeEvent(
        'REMITTANCE_ACCESS_REVOKED',
        PAYLOADS['REMITTANCE_ACCESS_REVOKED']!
      )
    );

    expect(result).toEqual({ status: 'processed' });
  });

  it('never carries the fee rate or the settlement debit into the e-mail', async () => {
    await service.processEvent(
      makeEvent('REMITTANCE_ORDER_CONFIRMED', {
        ...PAYLOADS['REMITTANCE_ORDER_CONFIRMED']!,
        remittanceFeePctSnapshot: 17.25,
        agentSettlementDebitUsdt: '16.550000',
      })
    );

    const notice = mockSend.mock.calls[0]![2];
    expect(Object.keys(notice).sort()).toEqual([
      'durationDays',
      'expiresAt',
      'priceUsd',
      'reference',
      'type',
    ]);
    const built = getRemittanceEmailTemplate(
      'Ada',
      notice,
      DEFAULT_EMAIL_LOCALE
    );
    expect(built.text).not.toContain('17.25');
    expect(built.text).not.toContain('16.55');
  });

  it('builds a mail for every event', () => {
    for (const eventType of EVENT_TYPES) {
      const notice = remittanceNoticeOf(
        eventType as Parameters<typeof remittanceNoticeOf>[0],
        PAYLOADS[eventType]!
      );
      const built = getRemittanceEmailTemplate(
        'Ada',
        notice!,
        DEFAULT_EMAIL_LOCALE
      );
      expect(built.subject).not.toMatch(/[{}]/);
      expect(built.text).not.toMatch(/\{\w+\}/);
    }
  });

  it('does not send the same event twice', async () => {
    const event = makeEvent(
      'REMITTANCE_ADMIN_URGENT',
      PAYLOADS['REMITTANCE_ADMIN_URGENT']!
    );

    await service.processEvent(event);
    const second = await service.processEvent(event);

    expect(second).toEqual({ status: 'skipped', reason: 'duplicate' });
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('lets the publisher retry a failed send', async () => {
    mockSend.mockResolvedValueOnce({ success: false, error: 'Resend down' });
    const event = makeEvent(
      'REMITTANCE_ADMIN_URGENT',
      PAYLOADS['REMITTANCE_ADMIN_URGENT']!
    );

    await expect(service.processEvent(event)).rejects.toThrow(
      InternalServerErrorException
    );
    await expect(service.processEvent(event)).resolves.toEqual({
      status: 'processed',
    });
  });
});
