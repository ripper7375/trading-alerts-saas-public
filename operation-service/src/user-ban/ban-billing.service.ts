/**
 * The only place the ban system changes billing (order UB-3e §7).
 *
 * `reconcile` works out what Stripe should hold from the case, reads what it holds and changes only
 * the difference, so a retry or an overlap cannot leave the two disagreeing. Terminate, its undo,
 * unban and the worker all go through it. `pause` and `resume` are the admin's two buttons: there a
 * Stripe error is shown and the case keeps no change.
 *
 * Three rules hold everywhere: the earlier `cancel_at_period_end` is saved before it is changed,
 * Stripe is never called inside a database transaction, and only what carries this case's mark is
 * undone. Nothing here charges, refunds, or changes a price. `"Subscription"` is never written: the
 * Stripe webhook keeps it.
 */

import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type Stripe from 'stripe';

import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

import { newBilling, type BillingState } from './ban-billing.state';
import { BanBillingStripe, BillingKeyMissing } from './ban-billing.stripe';
import { UserBanConfigService } from './user-ban-config.service';

export type BillingOutcome = 'none' | BillingState['status'];

interface ButtonCommand {
  caseRef: string;
  adminId: string;
  reason: string;
  expectedVersion: number;
}

interface LoadedCase {
  id: string;
  userId: string;
  status: string;
  version: number;
  undoUntil: Date | null;
  priorStatuses: Record<string, unknown>;
  billing: BillingState | undefined;
}

interface AuditEntry {
  action: string;
  detail: Prisma.InputJsonObject;
  adminId?: string;
}

/** `keep_as_draft`: nothing is charged and an admin may still collect by hand (Davin, S1). */
const PAUSE_BEHAVIOR = 'keep_as_draft';
/** Past `undoUntil`, so a late undo and the cancel cannot both happen. */
export const CANCEL_MARGIN_MS = 5 * 60_000;
const LOCK_TTL_MS = 60_000;
const OPEN_CASE: readonly string[] = ['OPEN', 'APPEALED'];
const ENDED: readonly string[] = ['canceled', 'incomplete_expired'];

function refusal(
  status: number,
  error: string,
  message: string
): HttpException {
  return new HttpException({ error, message }, status);
}

function isMissing(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'resource_missing';
}

/** Why a person has to change this subscription, if they do. */
function handReason(
  subscription: Stripe.Subscription
): 'SCHEDULE' | 'CUSTOM_CANCEL' | null {
  if (subscription.schedule) return 'SCHEDULE';
  if (subscription.cancel_at && !subscription.cancel_at_period_end) {
    return 'CUSTOM_CANCEL';
  }
  return null;
}

@Injectable()
export class BanBillingService {
  private readonly logger = new Logger(BanBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly stripe: BanBillingStripe,
    private readonly config: UserBanConfigService
  ) {}

  async pause(
    command: ButtonCommand
  ): Promise<{ caseRef: string; outcome: 'paused' | 'already_paused' }> {
    return this.button(command, async (banCase, stripe, billing) => {
      const { caseRef, adminId, reason } = command;
      const live = await stripe.subscriptions.retrieve(billing.subscriptionId);
      const why = ENDED.includes(live.status) ? 'ENDED' : handReason(live);
      if (why) {
        throw refusal(
          409,
          'BILLING_BY_HAND',
          `Change this subscription in the Stripe Dashboard (${why})`
        );
      }

      const ours = live.metadata?.['ub_pause'] === caseRef;
      if (live.pause_collection && !ours) {
        throw refusal(
          409,
          'BILLING_PAUSED_ELSEWHERE',
          'This subscription was paused outside the ban system'
        );
      }
      if (live.pause_collection && billing.pauseWanted) return 'already_paused';

      if (!live.pause_collection) {
        await stripe.subscriptions.update(live.id, {
          pause_collection: { behavior: PAUSE_BEHAVIOR },
          metadata: { ub_pause: caseRef },
        });
      }
      await this.save(banCase, { pauseWanted: true }, [
        { action: 'BILLING_PAUSE', adminId, detail: { reason } },
      ]);
      return 'paused';
    });
  }

  async resume(
    command: ButtonCommand
  ): Promise<{ caseRef: string; outcome: 'resumed' | 'already_running' }> {
    return this.button(command, async (banCase, stripe, billing) => {
      const { caseRef, adminId, reason } = command;
      const live = await stripe.subscriptions.retrieve(billing.subscriptionId);
      if (!live.pause_collection) {
        // Resumed in the Dashboard: the case stops saying it is paused.
        await this.save(banCase, { pauseWanted: false }, []);
        return 'already_running';
      }
      if (live.metadata?.['ub_pause'] !== caseRef) {
        throw refusal(
          409,
          'BILLING_PAUSED_ELSEWHERE',
          'This subscription was paused outside the ban system'
        );
      }
      await stripe.subscriptions.update(live.id, {
        pause_collection: '',
        metadata: { ub_pause: '' },
      });
      await this.save(banCase, { pauseWanted: false }, [
        { action: 'BILLING_RESUME', adminId, detail: { reason } },
      ]);
      return 'resumed';
    });
  }

  /** Make Stripe match the case. Never rejects: what is left to do is on the case. */
  async reconcile(caseRef: string, now = new Date()): Promise<BillingOutcome> {
    try {
      if (!(await this.load(caseRef))?.billing) return 'none';
      return await this.locked(caseRef, 'pending', async () => {
        // Read again: the case may have moved while the lock was taken.
        const banCase = await this.load(caseRef);
        if (!banCase?.billing) return 'none';
        try {
          return await this.converge(caseRef, banCase, banCase.billing, now);
        } catch (error) {
          return await this.recordFailure(banCase, banCase.billing, error);
        }
      });
    } catch (error) {
      this.logger.error('Billing could not be reconciled', {
        caseRef,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return 'pending';
    }
  }

  private async converge(
    caseRef: string,
    banCase: LoadedCase,
    billing: BillingState,
    now: Date
  ): Promise<BillingOutcome> {
    const stripe = this.stripe.client();
    const audit: AuditEntry[] = [];
    const patch: Partial<BillingState> = { failures: 0, note: null };
    if (banCase.status === 'UNBANNED') patch.pauseWanted = false;
    const pauseWanted = patch.pauseWanted ?? billing.pauseWanted;
    const finish = async (
      status: BillingState['status'],
      note: BillingState['note'] = null
    ): Promise<BillingOutcome> =>
      this.save(banCase, { ...patch, status, note }, audit);

    let live: Stripe.Subscription;
    try {
      live = await stripe.subscriptions.retrieve(billing.subscriptionId);
    } catch (error) {
      if (isMissing(error)) return finish('synced');
      throw error;
    }
    if (ENDED.includes(live.status)) return finish('synced');

    if (!pauseWanted && live.metadata?.['ub_pause'] === caseRef) {
      // Someone who changed the behaviour by hand keeps their pause; only the mark goes.
      const stillOurs = live.pause_collection?.behavior === PAUSE_BEHAVIOR;
      await stripe.subscriptions.update(live.id, {
        ...(stillOurs ? { pause_collection: '' as const } : {}),
        metadata: { ub_pause: '' },
      });
      if (stillOurs) audit.push({ action: 'BILLING_RESUME', detail: {} });
    }

    if (banCase.status !== 'TERMINATED') {
      if (live.metadata?.['ub_stop'] === caseRef) {
        const restored = billing.priorCancelAtPeriodEnd ?? false;
        await stripe.subscriptions.update(live.id, {
          cancel_at_period_end: restored,
          metadata: { ub_stop: '' },
        });
        audit.push({
          action: 'BILLING_RENEWAL_RESTORED',
          detail: { cancelAtPeriodEnd: restored },
        });
      }
      patch.priorCancelAtPeriodEnd = null;
      return finish('synced');
    }

    if (!(await this.config.cancelsBillingOnTerminate())) {
      return finish('by_hand', 'AUTOMATION_OFF');
    }
    const why = handReason(live);
    if (why) return finish('by_hand', why);

    if (billing.priorCancelAtPeriodEnd === null) {
      // Saved first: a retry after a lost answer must not read our own change back as theirs.
      await this.save(
        banCase,
        { priorCancelAtPeriodEnd: live.cancel_at_period_end },
        []
      );
    }

    const due =
      banCase.undoUntil !== null &&
      now.getTime() > banCase.undoUntil.getTime() + CANCEL_MARGIN_MS;
    if (due) {
      // No parameters: no proration, no final invoice, no refund.
      await stripe.subscriptions.cancel(live.id);
      audit.push({ action: 'BILLING_CANCELLED', detail: {} });
      return finish('synced');
    }
    if (!live.cancel_at_period_end) {
      await stripe.subscriptions.update(live.id, {
        cancel_at_period_end: true,
        metadata: { ub_stop: caseRef },
      });
      audit.push({ action: 'BILLING_RENEWAL_STOPPED', detail: {} });
    }
    return finish('scheduled');
  }

  /**
   * The parts both buttons share: the page is current, the case is open, there is something that
   * renews, one run at a time, and a Stripe error leaves only an audit row.
   */
  private async button<Outcome extends string>(
    command: ButtonCommand,
    act: (
      banCase: LoadedCase,
      stripe: Stripe,
      billing: BillingState
    ) => Promise<Outcome>
  ): Promise<{ caseRef: string; outcome: Outcome }> {
    const { caseRef, adminId } = command;
    const found = await this.load(caseRef);
    if (!found) throw refusal(404, 'CASE_NOT_FOUND', 'No such case');

    return this.locked(caseRef, null, async () => {
      const banCase = (await this.load(caseRef)) ?? found;
      if (banCase.version !== command.expectedVersion) {
        throw refusal(
          409,
          'CASE_VERSION_CONFLICT',
          'This case has changed. Reload it and try again'
        );
      }
      if (!OPEN_CASE.includes(banCase.status)) {
        throw refusal(409, 'CASE_NOT_OPEN', 'This case is already closed');
      }
      const row = await this.prisma.subscription.findUnique({
        where: { userId: banCase.userId },
        select: { stripeSubscriptionId: true },
      });
      const id = row?.stripeSubscriptionId;
      if (!id) {
        throw refusal(
          409,
          'NO_RECURRING_BILLING',
          'This account has no subscription that renews in Stripe'
        );
      }

      // Recorded before Stripe is asked, so an unban knows to look even if the answer is lost.
      const billing = { ...(banCase.billing ?? newBilling(id)) };
      billing.subscriptionId = id;
      await this.save(banCase, billing, []);

      try {
        const outcome = await act(banCase, this.stripe.client(), billing);
        return { caseRef, outcome };
      } catch (error) {
        if (error instanceof HttpException) throw error;
        this.logger.error('A billing action failed', {
          caseRef,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        await this.audit(this.prisma, banCase.id, {
          action: 'BILLING_FAILED',
          adminId,
          detail: {},
        });
        throw refusal(
          502,
          'BILLING_UNAVAILABLE',
          error instanceof BillingKeyMissing
            ? error.message
            : 'Stripe did not answer. Nothing was changed on the case'
        );
      }
    });
  }

  /** One run per case. `busy` is returned when another has it; `null` refuses the request. */
  private async locked<T>(
    caseRef: string,
    busy: T | null,
    work: () => Promise<T>
  ): Promise<T> {
    const key = `userban:billing:${caseRef}`;
    const client = this.redis.getClient();
    if ((await client.set(key, '1', 'PX', LOCK_TTL_MS, 'NX')) !== 'OK') {
      if (busy !== null) return busy;
      throw refusal(
        409,
        'BILLING_BUSY',
        'Billing of this case is being changed. Try again in a moment'
      );
    }
    try {
      return await work();
    } finally {
      // Left to expire if Redis is gone by now.
      await client.del(key).catch(() => undefined);
    }
  }

  private async load(caseRef: string): Promise<LoadedCase | null> {
    const found = await this.prisma.userBanCase.findUnique({
      where: { ref: caseRef },
      select: {
        id: true,
        userId: true,
        status: true,
        version: true,
        undoUntil: true,
        priorStatuses: true,
      },
    });
    if (!found) return null;
    const priorStatuses = (found.priorStatuses ?? {}) as Record<
      string,
      unknown
    >;
    return {
      ...found,
      priorStatuses,
      billing: priorStatuses['billing'] as BillingState | undefined,
    };
  }

  /**
   * Merge into the case's billing record under the user row's lock, which every case action takes.
   * A case that moved since it was read stays `pending`, to be looked at again. An admin's entry
   * also raises the case's version.
   */
  private async save(
    acted: LoadedCase,
    patch: Partial<BillingState>,
    entries: AuditEntry[]
  ): Promise<BillingState['status']> {
    const byAdmin = entries.some((entry) => entry.adminId);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${acted.userId} FOR UPDATE`;
      const current = await tx.userBanCase.findUnique({
        where: { id: acted.id },
        select: { status: true, version: true, priorStatuses: true },
      });
      if (!current) throw refusal(404, 'CASE_NOT_FOUND', 'No such case');
      const prior = (current.priorStatuses ?? {}) as Record<string, unknown>;
      const next = {
        ...((prior['billing'] as BillingState | undefined) ??
          newBilling(patch.subscriptionId ?? '')),
        ...patch,
      };
      const moved =
        current.version !== acted.version || current.status !== acted.status;
      if (moved) next.status = 'pending';

      await tx.userBanCase.update({
        where: { id: acted.id },
        data: {
          priorStatuses: {
            ...prior,
            billing: next,
          } as unknown as Prisma.InputJsonObject,
          ...(byAdmin ? { version: { increment: 1 } } : {}),
        },
      });
      for (const entry of entries) await this.audit(tx, acted.id, entry);
      return next.status;
    });
  }

  /** Counted on the case; audited when the trouble starts, not on every retry. */
  private async recordFailure(
    banCase: LoadedCase,
    billing: BillingState,
    error: unknown
  ): Promise<BillingOutcome> {
    const note =
      error instanceof BillingKeyMissing ? 'NO_STRIPE_KEY' : 'STRIPE_ERROR';
    this.logger.error('Billing is not yet as the case wants it', {
      caseId: banCase.id,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return this.save(
      banCase,
      { status: 'pending', note, failures: billing.failures + 1 },
      billing.failures === 0
        ? [{ action: 'BILLING_FAILED', detail: { note } }]
        : []
    );
  }

  private async audit(
    client: Pick<Prisma.TransactionClient, 'userBanAuditLog'>,
    caseId: string,
    entry: AuditEntry
  ): Promise<void> {
    await client.userBanAuditLog.create({
      data: {
        caseId,
        actorType: entry.adminId ? 'ADMIN' : 'SYSTEM',
        actorId: entry.adminId ?? null,
        action: entry.action,
        detail: entry.detail,
      },
    });
  }
}
