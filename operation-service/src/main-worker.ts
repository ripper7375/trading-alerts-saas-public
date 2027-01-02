import { initOtel } from './otel';

initOtel('operation-service');

import { NestFactory } from '@nestjs/core';

import { AccountDeletionScheduler } from './account-deletion/account-deletion.scheduler';
import { AlertCronScheduler } from './alert-engine/alert-cron.scheduler';
import { AlertWorkerService } from './alert-engine/alert-worker.service';
import { AppModule } from './app.module';
import { PinoLoggerService } from './common/logging/logging.service';
import { TrialAbuseScheduler } from './trial-abuse/trial-abuse.scheduler';
import { BanBillingScheduler } from './user-ban/ban-billing.scheduler';
import { BanMarkerRepairScheduler } from './user-ban/ban-marker-repair.scheduler';
import { BanNoticeScheduler } from './user-ban/ban-notice.scheduler';
import { DetectionConsumer } from './user-ban/detection/detection.consumer';
import { DetectionRetentionScheduler } from './user-ban/detection/detection-retention.scheduler';

/**
 * Alert worker entrypoint — long-running process, separate from main.ts's
 * HTTP process. Deploy as its own Railway service, NOT on serverless.
 * Requires DATABASE_URL and REDIS_URL.
 *
 * Ported from scripts/alert-worker.ts. Unlike source's plain
 * process.on('SIGINT'/'SIGTERM') handlers, shutdown here goes through
 * Nest's own shutdown hooks (enableShutdownHooks) — AlertWorkerService,
 * AlertQueueService, RedisService, and PrismaService all drain via their
 * own onModuleDestroy hooks, no separate manual signal handler (which would
 * double-fire alongside Nest's own re-emitted signal).
 *
 * @module main-worker
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(PinoLoggerService));
  // useProcessExit: end with process.exit(0) once the hooks are done, like
  // main.ts. By default Nest removes its listeners and re-sends the signal to
  // the process, so the worker would end by being killed with the signal. This
  // is an application context (no HTTP server, nothing to drain besides the
  // hooks), so exiting right after the hooks is safe.
  app.enableShutdownHooks(undefined, { useProcessExit: true });

  const worker = app.get(AlertWorkerService);
  const scheduler = app.get(AlertCronScheduler);
  const deletionScheduler = app.get(AccountDeletionScheduler);
  const billingScheduler = app.get(BanBillingScheduler);
  const noticeScheduler = app.get(BanNoticeScheduler);
  const sampleReviewScheduler = app.get(TrialAbuseScheduler);
  const signalConsumer = app.get(DetectionConsumer);
  const signalRetention = app.get(DetectionRetentionScheduler);
  const markerRepair = app.get(BanMarkerRepairScheduler);

  await worker.start();
  scheduler.enable();
  // F21: the 24 h half of account deletion runs here, never in the HTTP process.
  deletionScheduler.enable();
  // UB-3e: billing of banned and terminated accounts, also here only.
  billingScheduler.enable();
  // UB-4d: the "account closed" notices, once a terminate can no longer be undone.
  noticeScheduler.enable();
  // T2a/T2c: with trial_abuse.mode off it reads and writes nothing; only `enforce` acts.
  sampleReviewScheduler.enable();
  // UB-6a: reads signals and keeps scores; enforces nothing.
  signalConsumer.start();
  signalRetention.enable();
  // UB-7a: every 5 minutes, makes the ban markers in Redis agree with the database.
  markerRepair.enable();

  console.warn('[alert-worker] running');
}

void bootstrap().catch((error) => {
  console.error('[alert-worker] fatal:', error);
  process.exit(1);
});
