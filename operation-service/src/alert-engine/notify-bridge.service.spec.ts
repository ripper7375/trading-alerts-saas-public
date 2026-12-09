/**
 * Tests for the cross-process notify bridge: message build / parse
 * (publisher-side assertions only — the subscriber loop stays in the
 * monolith).
 *
 * Ported verbatim from __tests__/alert-engine/notify-bridge.test.ts
 * (Session 4B-2, File 11/13) — assertions unchanged.
 */

import {
  buildAlertFiredMessage,
  NotifyBridgeService,
  parseAlertFired,
  publishAlertFired,
  type AlertFiredMessage,
  type AlertNotification,
} from './notify-bridge.service';
import type { FireEvent } from './types';

const fire: FireEvent = {
  alertId: 'a1',
  userId: 'u1',
  symbol: 'XAUUSD',
  timeframe: 'M10',
  levelId: 'channel_top',
  levelPrice: 2050,
  touchPrice: 2050.4,
  time: 1717000000,
  oneShot: false,
};

describe('notify-bridge messages', () => {
  it('builds a fired message with notification + marker', () => {
    const msg = buildAlertFiredMessage(fire, '2026-06-27T00:00:00.000Z');
    expect(msg.userId).toBe('u1');
    expect(msg.notification.type).toBe('ALERT');
    expect(msg.notification.id).toBe('alert_a1_1717000000');
    expect(msg.marker).toMatchObject({
      symbol: 'XAUUSD',
      timeframe: 'M10',
      levelId: 'channel_top',
      touchPrice: 2050.4,
      time: 1717000000,
    });
  });

  it('round-trips through publish + parse', async () => {
    const msg = buildAlertFiredMessage(fire, '2026-06-27T00:00:00.000Z');
    let published: { channel: string; payload: string } | null = null;
    const redis = {
      publish: async (channel: string, payload: string): Promise<number> => {
        published = { channel, payload };
        return 1;
      },
    };

    await publishAlertFired(redis, msg);
    expect(published).not.toBeNull();
    const parsed = parseAlertFired(
      (published as unknown as { payload: string }).payload
    );
    expect(parsed).toEqual<AlertFiredMessage>(msg);
  });

  it('publishes a notification with no marker, and parses it back', async () => {
    const publish = jest.fn().mockResolvedValue(1);
    const service = new NotifyBridgeService({
      getClient: () => ({ publish }),
    } as unknown as ConstructorParameters<typeof NotifyBridgeService>[0]);
    const notification: AlertNotification = {
      id: 'notification-1',
      type: 'ALERT',
      title: 'XAUUSD M5 alert',
      body: 'Price 2051.2 is above your target of 2050',
      priority: 'HIGH',
      link: '/alerts',
      createdAt: '2026-12-08T10:00:00.000Z',
    };

    await service.publishNotification('u1', notification);

    expect(publish).toHaveBeenCalledWith('alerts:fired', expect.any(String));
    expect(parseAlertFired(publish.mock.calls[0][1] as string)).toEqual({
      userId: 'u1',
      notification,
    });
  });

  it('parse returns null on garbage / incomplete payloads', () => {
    expect(parseAlertFired('not json')).toBeNull();
    expect(parseAlertFired(JSON.stringify({ userId: 'u1' }))).toBeNull();
    expect(
      parseAlertFired(JSON.stringify({ notification: {}, marker: {} }))
    ).toBeNull();
  });
});
