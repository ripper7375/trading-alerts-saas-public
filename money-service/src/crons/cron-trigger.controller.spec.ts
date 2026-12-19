/**
 * Cron Trigger Controller Tests (Session 4A-2, File 6/6)
 *
 * New code, no direct SOURCE. Confirms each endpoint calls the exact
 * scheduler method it's supposed to and returns its result — the guard
 * itself is tested separately in cron-secret.guard.spec.ts.
 */
import { Test } from '@nestjs/testing';

import { CronTriggerController } from './cron-trigger.controller';
import { CronsScheduler } from './crons.scheduler';

describe('CronTriggerController', () => {
  let controller: CronTriggerController;
  let schedulerMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    schedulerMock = {
      handleCheckExpiringSubscriptions: jest.fn().mockResolvedValue({ ok: 1 }),
      handleDailyMaintenance: jest.fn().mockResolvedValue({ ok: 2 }),
      handleDistributeCodes: jest.fn().mockResolvedValue({ ok: 3 }),
      handleDowngradeExpiredSubscriptions: jest
        .fn()
        .mockResolvedValue({ ok: 4 }),
      handleExpireCodes: jest.fn().mockResolvedValue({ ok: 5 }),
      handleProcessPendingDisbursements: jest.fn().mockResolvedValue({ ok: 6 }),
      handleSendMonthlyReports: jest.fn().mockResolvedValue({ ok: 7 }),
      handleSyncRiseWorksAccounts: jest.fn().mockResolvedValue({ ok: 8 }),
      handleApproveMaturedCommissions: jest.fn().mockResolvedValue({ ok: 9 }),
      handleExpireNoCardTrials: jest.fn().mockResolvedValue({ ok: 10 }),
      handleExpireTransferOrders: jest.fn().mockResolvedValue({ ok: 11 }),
      handleExpireResellerContracts: jest.fn().mockResolvedValue({ ok: 12 }),
      handleExpirePendingResellerCodes: jest.fn().mockResolvedValue({ ok: 13 }),
      handleResellerSlaAlerts: jest.fn().mockResolvedValue({ ok: 14 }),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [CronTriggerController],
      providers: [{ provide: CronsScheduler, useValue: schedulerMock }],
    }).compile();

    controller = moduleRef.get(CronTriggerController);
  });

  it('checkExpiringSubscriptions calls the scheduler and returns its result', async () => {
    await expect(controller.checkExpiringSubscriptions()).resolves.toEqual({
      ok: 1,
    });
    expect(
      schedulerMock.handleCheckExpiringSubscriptions
    ).toHaveBeenCalledTimes(1);
  });

  it('expireResellerContracts and expirePendingResellerCodes call the scheduler', async () => {
    await expect(controller.expireResellerContracts()).resolves.toEqual({
      ok: 12,
    });
    await expect(controller.expirePendingResellerCodes()).resolves.toEqual({
      ok: 13,
    });
    expect(schedulerMock.handleExpireResellerContracts).toHaveBeenCalledTimes(
      1
    );
    expect(
      schedulerMock.handleExpirePendingResellerCodes
    ).toHaveBeenCalledTimes(1);
  });

  it('resellerSlaAlerts calls the scheduler', async () => {
    await expect(controller.resellerSlaAlerts()).resolves.toEqual({ ok: 14 });
    expect(schedulerMock.handleResellerSlaAlerts).toHaveBeenCalledTimes(1);
  });

  it('dailyMaintenance calls the scheduler', async () => {
    await expect(controller.dailyMaintenance()).resolves.toEqual({ ok: 2 });
  });

  it('distributeCodes calls the scheduler', async () => {
    await expect(controller.distributeCodes()).resolves.toEqual({ ok: 3 });
  });

  it('downgradeExpiredSubscriptions calls the scheduler', async () => {
    await expect(controller.downgradeExpiredSubscriptions()).resolves.toEqual({
      ok: 4,
    });
  });

  it('expireCodes calls the scheduler', async () => {
    await expect(controller.expireCodes()).resolves.toEqual({ ok: 5 });
  });

  it('processPendingDisbursements calls the scheduler', async () => {
    await expect(controller.processPendingDisbursements()).resolves.toEqual({
      ok: 6,
    });
  });

  it('sendMonthlyReports calls the scheduler', async () => {
    await expect(controller.sendMonthlyReports()).resolves.toEqual({ ok: 7 });
  });

  it('approveMaturedCommissions calls the scheduler (DECISION-LOG F84)', async () => {
    await expect(controller.approveMaturedCommissions()).resolves.toEqual({
      ok: 9,
    });
    expect(schedulerMock.handleApproveMaturedCommissions).toHaveBeenCalledTimes(
      1
    );
    expect(
      schedulerMock.handleProcessPendingDisbursements
    ).not.toHaveBeenCalled();
  });

  it('expireNoCardTrials calls the scheduler (WP-B1)', async () => {
    await expect(controller.expireNoCardTrials()).resolves.toEqual({ ok: 10 });
    expect(schedulerMock.handleExpireNoCardTrials).toHaveBeenCalledTimes(1);
  });

  it('expireTransferOrders calls the scheduler (WP-B3)', async () => {
    await expect(controller.expireTransferOrders()).resolves.toEqual({
      ok: 11,
    });
  });

  it('syncRiseWorksAccounts calls the scheduler', async () => {
    await expect(controller.syncRiseWorksAccounts()).resolves.toEqual({
      ok: 8,
    });
  });
});
