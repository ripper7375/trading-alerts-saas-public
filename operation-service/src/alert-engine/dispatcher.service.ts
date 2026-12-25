import { Injectable, Optional } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { BarredAccountsService } from '../user-ban/barred-accounts.service';
import { alertEngineLogger, newFireCorrelationId } from './alert-engine.logger';
import { NotifyBridgeService } from './notify-bridge.service';
import type { Dispatch } from './evaluator';
import type { FireEvent } from './types';

/**
 * Fire dispatcher — persists a Notification, updates the Alert, and publishes
 * a cross-process fired-alert message (delivered live by the monolith web
 * process's Socket.IO bridge).
 *
 * @module alert-engine/dispatcher.service
 */
@Injectable()
export class DispatcherService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifyBridge: NotifyBridgeService,
    // Optional only for tests that build the class by hand; the module always provides it
    // (user-ban.wiring.spec.ts).
    @Optional() private readonly barred?: BarredAccountsService
  ) {}

  dispatch: Dispatch = async (fire: FireEvent): Promise<void> => {
    const correlationId = newFireCorrelationId();
    const log = alertEngineLogger.child({
      correlationId,
      alertId: fire.alertId,
      symbol: fire.symbol,
      timeframe: fire.timeframe,
    });
    // A fire queued before the ban still reaches this worker. Its one-shot mark is already spent:
    // the price did cross while the account was active.
    if (await this.barred?.isBarred(fire.userId)) {
      log.info('fire skipped: the account is not active');
      return;
    }
    log.info('dispatching fire');

    const title = `${fire.symbol} ${fire.timeframe} alert`;
    const body = `Price ${fire.touchPrice} touched ${fire.levelId} @ ${fire.levelPrice}`;
    const link = `/charts/${fire.symbol}/${fire.timeframe}`;

    await this.prisma.$transaction(async (tx) => {
      await tx.notification.create({
        data: {
          userId: fire.userId,
          type: 'ALERT',
          priority: 'HIGH',
          title,
          body,
          link,
        },
      });
      await tx.alert.update({
        where: { id: fire.alertId },
        data: {
          lastTriggered: new Date(),
          triggerCount: { increment: 1 },
          ...(fire.oneShot ? { isActive: false } : {}),
        },
      });
    });

    // Remediation Tier 2 §6.7: the transaction above is the dispatch. The live
    // push below is best effort. This job runs under BullMQ with 5 attempts, and
    // a throw from here used to run the whole job again: another Notification
    // row and another triggerCount increment per attempt, up to 5 copies of one
    // fire, because a Redis pub/sub call failed after the data was committed.
    // The notification is in the database either way (the bell shows it on the
    // next load); only the instant socket push is lost for this fire.
    try {
      await this.notifyBridge.publish(fire, new Date().toISOString());
    } catch (error) {
      log.error(
        { error: error instanceof Error ? error.message : 'Unknown error' },
        'live alert push failed after the notification was stored'
      );
    }
    log.info('fire dispatched');
  };
}
