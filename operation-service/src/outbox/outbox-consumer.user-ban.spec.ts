/**
 * UB-2b: the three user-ban outbox events repeat the gate sync (delivery is at least once) and
 * reminders are not sent to a banned account. The events here name no case, so no e-mail goes to
 * the person (outbox-consumer.case-emails.spec.ts). A ban also alerts the administrators:
 * outbox-consumer.ban-alerts.spec.ts.
 */

import type { BanGateService } from '../user-ban/ban-gate.service';
import type { BarredAccountsService } from '../user-ban/barred-accounts.service';

import type { OutboxEventDto } from './dto/outbox-event.dto';
import { OutboxConsumerService } from './outbox-consumer.service';

function harness(barred: string[] = []) {
  const findUnique = jest.fn().mockResolvedValue({
    email: 'ada@example.com',
    name: 'Ada',
  });
  const sync = jest.fn().mockResolvedValue(undefined);
  const set = jest.fn().mockResolvedValue('OK');
  const redis = { set, get: jest.fn(), del: jest.fn(), publish: jest.fn() };
  const service = new OutboxConsumerService(
    { user: { findUnique } } as unknown as ConstructorParameters<
      typeof OutboxConsumerService
    >[0],
    { getClient: () => redis } as unknown as ConstructorParameters<
      typeof OutboxConsumerService
    >[1],
    {} as ConstructorParameters<typeof OutboxConsumerService>[2],
    {} as ConstructorParameters<typeof OutboxConsumerService>[3],
    { sync } as unknown as BanGateService,
    {
      isBarred: async (id: string) => barred.includes(id),
    } as unknown as BarredAccountsService
  );
  return { service, findUnique, sync, set };
}

const event = (
  eventType: string,
  payload: Record<string, unknown> = {}
): OutboxEventDto => ({
  id: 'evt1',
  aggregateType: 'User',
  aggregateId: 'u1',
  eventType,
  payload,
});

describe('OutboxConsumerService and user-ban events', () => {
  it.each(['USER_UNBANNED', 'USER_TERMINATED'])(
    '%s syncs the gate and sends nothing',
    async (eventType) => {
      const h = harness();

      await expect(h.service.processEvent(event(eventType))).resolves.toEqual({
        status: 'processed',
      });

      expect(h.sync).toHaveBeenCalledWith('u1');
      expect(h.findUnique).not.toHaveBeenCalled();
      expect(h.set).not.toHaveBeenCalled();
    }
  );

  it('is safe to run twice', async () => {
    const h = harness();

    await h.service.processEvent(event('USER_BANNED'));
    await h.service.processEvent(event('USER_BANNED'));

    expect(h.sync).toHaveBeenCalledTimes(2);
  });

  it('fails the delivery when the sync fails, so the publisher retries', async () => {
    const h = harness();
    h.sync.mockRejectedValue(new Error('redis down'));

    await expect(h.service.processEvent(event('USER_BANNED'))).rejects.toThrow(
      'redis down'
    );
  });

  const later = new Date(Date.now() + 3 * 86_400_000).toISOString();

  it.each([
    ['TRIAL_ENDING_REMINDER', { endsAt: later }],
    ['SAMPLE_TRIAL_ENDING_REMINDER', { endsAt: later }],
    ['PREPAID_EXPIRING_REMINDER', { expiresAt: later }],
  ])('%s is skipped for a banned account', async (eventType, payload) => {
    const h = harness(['u1']);

    await expect(
      h.service.processEvent(event(eventType, payload))
    ).resolves.toEqual({ status: 'skipped', reason: 'account-not-active' });
    expect(h.findUnique).not.toHaveBeenCalled();
  });
});
