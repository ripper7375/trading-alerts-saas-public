/**
 * UB-2b: the alert engine skips a banned or terminated account and resumes after an unban, without
 * changing any alert row (design §9.3).
 */

import type { BarredAccountsService } from '../user-ban/barred-accounts.service';

import { AlertCheckerService } from './alert-checker.service';
import { DispatcherService } from './dispatcher.service';
import { evaluatePriceEvent } from './evaluator';
import { createMemoryStateStore } from './state';
import type { AlertWatch, FireEvent, PriceEvent } from './types';

/** The part of `BarredAccountsService` the engine asks. */
function barredList(ids: string[]) {
  const set = new Set(ids);
  return {
    set,
    service: {
      barredIds: async () => set,
      isBarred: async (id: string) => set.has(id),
    } as unknown as BarredAccountsService,
  };
}

const fire: FireEvent = {
  alertId: 'a1',
  userId: 'u1',
  symbol: 'XAUUSD',
  timeframe: 'M10',
  levelId: 'channel_top',
  levelPrice: 2050,
  touchPrice: 2050.4,
  time: 1717000000,
  oneShot: true,
};

describe('DispatcherService and a banned user', () => {
  function harness(banned: string[]) {
    const notificationCreate = jest.fn();
    const alertUpdate = jest.fn();
    const publish = jest.fn();
    const prisma = {
      $transaction: jest.fn(async (work: (tx: unknown) => Promise<void>) =>
        work({
          notification: { create: notificationCreate },
          alert: { update: alertUpdate },
        })
      ),
    } as unknown as ConstructorParameters<typeof DispatcherService>[0];
    const list = barredList(banned);
    const service = new DispatcherService(
      prisma,
      { publish } as unknown as ConstructorParameters<
        typeof DispatcherService
      >[1],
      list.service
    );
    return { service, list, notificationCreate, alertUpdate, publish };
  }

  it('stores and pushes nothing, and leaves the alert untouched', async () => {
    const h = harness(['u1']);

    await h.service.dispatch(fire);

    expect(h.notificationCreate).not.toHaveBeenCalled();
    expect(h.alertUpdate).not.toHaveBeenCalled();
    expect(h.publish).not.toHaveBeenCalled();
  });

  it('delivers again once the user is unbanned', async () => {
    const h = harness(['u1']);
    await h.service.dispatch(fire);

    h.list.set.delete('u1');
    await h.service.dispatch(fire);

    expect(h.notificationCreate).toHaveBeenCalledTimes(1);
    expect(h.publish).toHaveBeenCalledTimes(1);
  });
});

describe('evaluatePriceEvent with a muted user', () => {
  const watch: AlertWatch = {
    alertId: 'a1',
    drawingAlertId: 'da1',
    userId: 'u1',
    symbol: 'XAUUSD',
    timeframe: 'M10',
    levelId: 'l1',
    valueAt: () => 2050,
    tolerance: 0,
    direction: 'either',
    cooldownSec: 60,
    oneShot: true,
  };
  const price = (close: number, time: number): PriceEvent => ({
    symbol: 'XAUUSD',
    timeframe: 'M10',
    open: close,
    close,
    low: close,
    high: close,
    time,
    final: true,
  });

  it('neither fires nor spends the one-shot or cooldown while muted', async () => {
    const state = createMemoryStateStore();
    const dispatch = jest.fn();
    const muted = new Set(['u1']);
    const isMuted = async (userId: string) => muted.has(userId);
    const run = (close: number, time: number) =>
      evaluatePriceEvent(price(close, time), [watch], state, dispatch, isMuted);

    await run(2040, 1);
    await run(2060, 2); // crosses while banned
    expect(dispatch).not.toHaveBeenCalled();

    muted.clear();
    await run(2061, 3); // no new cross: the banned one is not replayed
    expect(dispatch).not.toHaveBeenCalled();

    await run(2040, 4); // the next real cross fires
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});

describe('AlertCheckerService and a banned user', () => {
  function harness(banned: string[], alerts: object[] = []) {
    const findMany = jest.fn().mockResolvedValue(alerts);
    const prisma = {
      alert: { findMany },
    } as unknown as ConstructorParameters<typeof AlertCheckerService>[0];
    const service = new AlertCheckerService(
      prisma,
      {} as ConstructorParameters<typeof AlertCheckerService>[1],
      barredList(banned).service
    );
    // No price, so the check stops after asking which symbols it has to look at.
    const price = jest.fn().mockResolvedValue(0);
    Object.assign(service, { fetchCurrentPrice: price });
    return { service, findMany, price };
  }

  const alertOf = (userId: string, symbol: string) => ({
    id: `alert-${userId}`,
    userId,
    symbol,
    timeframe: 'M10',
  });

  it('does not check the alerts of banned accounts', async () => {
    const { service, price } = harness(
      ['u1', 'u2'],
      [alertOf('u1', 'XAUUSD'), alertOf('u3', 'EURUSD')]
    );

    await service.checkAlerts();

    expect(price.mock.calls.map(([symbol]) => symbol)).toEqual(['EURUSD']);
  });

  // A query parameter per banned account would, past the database's bind limit, stop every
  // alert check, so the list is applied to the rows instead.
  it('does not put the banned ids into the query, however many there are', async () => {
    const many = Array.from({ length: 70_000 }, (_, n) => `banned-${n}`);
    const { service, findMany } = harness(many);

    await service.checkAlerts();

    expect(findMany).toHaveBeenCalledWith({ where: { isActive: true } });
  });

  it('asks the same query as before when nobody is banned', async () => {
    const { service, findMany } = harness([]);

    await service.checkAlerts();

    expect(findMany).toHaveBeenCalledWith({ where: { isActive: true } });
  });
});
