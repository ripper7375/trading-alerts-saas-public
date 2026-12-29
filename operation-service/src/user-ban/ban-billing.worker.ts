/**
 * What the ban system does about billing without being asked (order UB-3e): finish a change Stripe
 * did not take, cancel a terminated account's subscription once the undo window is over, and tell
 * the administrators when a banned account is about to renew or a change keeps failing.
 *
 * Only a case that carries a billing record is changed, so a case closed before this unit is never
 * touched. One case's failure does not stop the others.
 */

import { Injectable, Logger } from '@nestjs/common';

import { sendEmail } from '../email/email.util';
import { PrismaService } from '../prisma/prisma.service';

import { BanBillingService, CANCEL_MARGIN_MS } from './ban-billing.service';
import type { BillingState } from './ban-billing.state';
import { BanBillingStripe } from './ban-billing.stripe';
import { UserBanConfigService } from './user-ban-config.service';

/** Failed attempts in a row (25 minutes at one every 5) before the admins hear of it. */
const ALERT_AFTER_FAILURES = 5;
const HOUR_MS = 3_600_000;

interface Admin {
  id: string;
  email: string;
}

interface Notice {
  link: string;
  title: string;
  body: string;
  subject: string;
}

const billingOf = (priorStatuses: unknown): BillingState | undefined =>
  (priorStatuses as { billing?: BillingState } | null)?.billing;

@Injectable()
export class BanBillingWorker {
  private readonly logger = new Logger(BanBillingWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly billing: BanBillingService,
    private readonly stripe: BanBillingStripe,
    private readonly config: UserBanConfigService
  ) {}

  async run(now = new Date()): Promise<void> {
    await this.finishPending(now);
    await this.cancelDue(now);
    await this.alertRenewals(now);
  }

  private async finishPending(now: Date): Promise<void> {
    const cases = await this.prisma.userBanCase.findMany({
      where: {
        priorStatuses: { path: ['billing', 'status'], equals: 'pending' },
      },
      select: { ref: true },
    });
    for (const { ref } of cases) {
      await this.isolated(ref, async () => {
        if ((await this.billing.reconcile(ref, now)) !== 'pending') return;
        await this.alertIfStuck(ref);
      });
    }
  }

  private async cancelDue(now: Date): Promise<void> {
    const cases = await this.prisma.userBanCase.findMany({
      where: {
        status: 'TERMINATED',
        undoUntil: { lte: new Date(now.getTime() - CANCEL_MARGIN_MS) },
        priorStatuses: { path: ['billing', 'status'], equals: 'scheduled' },
      },
      select: { ref: true },
    });
    for (const { ref } of cases) {
      await this.isolated(ref, async () => {
        await this.billing.reconcile(ref, now);
      });
    }
  }

  private async alertIfStuck(caseRef: string): Promise<void> {
    const found = await this.prisma.userBanCase.findUnique({
      where: { ref: caseRef },
      select: { priorStatuses: true },
    });
    const failures = billingOf(found?.priorStatuses)?.failures ?? 0;
    if (failures < ALERT_AFTER_FAILURES) return;
    const link = `/admin/user-ban/${caseRef}?billing=failed`;
    await this.tell(await this.untold(link), {
      link,
      title: 'Billing change failing',
      body: `Billing of case ${caseRef} could not be changed. Open it to check.`,
      subject: `Billing change failing: case ${caseRef}`,
    });
  }

  private async alertRenewals(now: Date): Promise<void> {
    const hours = await this.config.renewalAlertHours();
    const until = now.getTime() + hours * HOUR_MS;
    const cases = await this.prisma.userBanCase.findMany({
      where: { status: { in: ['OPEN', 'APPEALED'] } },
      select: { ref: true, userId: true, priorStatuses: true },
    });
    for (const banCase of cases) {
      if (billingOf(banCase.priorStatuses)?.pauseWanted) continue;
      await this.isolated(banCase.ref, () =>
        this.alertRenewal(banCase.ref, banCase.userId, now.getTime(), until)
      );
    }
  }

  private async alertRenewal(
    caseRef: string,
    userId: string,
    from: number,
    until: number
  ): Promise<void> {
    const row = await this.prisma.subscription.findUnique({
      where: { userId },
      select: {
        status: true,
        stripeSubscriptionId: true,
        stripeCurrentPeriodEnd: true,
      },
    });
    const renews = row?.stripeCurrentPeriodEnd?.getTime() ?? 0;
    if (!row?.stripeSubscriptionId || row.status === 'CANCELED') return;
    if (renews <= from || renews > until) return;

    const date = new Date(renews).toISOString().slice(0, 10);
    const link = `/admin/user-ban/${caseRef}?renewal=${date}`;
    const admins = await this.untold(link);
    if (admins.length === 0) return;

    // Stripe says whether anything will actually be charged.
    const live = await this.stripe
      .client()
      .subscriptions.retrieve(row.stripeSubscriptionId);
    if (live.pause_collection || live.cancel_at_period_end) return;
    if (live.status === 'canceled') return;

    await this.tell(admins, {
      link,
      title: 'Banned account renews soon',
      body: `Case ${caseRef} is undecided and its subscription renews on ${date}.`,
      subject: `Banned account renews on ${date}: case ${caseRef}`,
    });
  }

  /** The active admins who have no notification with this link yet. */
  private async untold(link: string): Promise<Admin[]> {
    const admins = await this.prisma.user.findMany({
      where: { role: 'ADMIN', isActive: true, deletedAt: null },
      select: { id: true, email: true },
    });
    const missing: Admin[] = [];
    for (const admin of admins) {
      const told = await this.prisma.notification.findFirst({
        where: { userId: admin.id, type: 'SYSTEM', link },
        select: { id: true },
      });
      if (!told) missing.push(admin);
    }
    return missing;
  }

  /** A notification and an English e-mail with the case and its link, nothing about the person. */
  private async tell(admins: Admin[], notice: Notice): Promise<void> {
    const base = (process.env['NEXTAUTH_URL'] ?? '').replace(/\/+$/, '');
    for (const admin of admins) {
      await this.prisma.notification.create({
        data: {
          userId: admin.id,
          type: 'SYSTEM',
          priority: 'HIGH',
          title: notice.title,
          body: notice.body,
          link: notice.link,
        },
      });
      const result = await sendEmail(
        admin.email,
        notice.subject,
        `<p>${notice.body}</p><p><a href="${base}${notice.link}">Open the case</a></p>`
      );
      if (!result.success) {
        this.logger.warn('Could not send a billing alert e-mail', {
          adminId: admin.id,
          error: result.error,
        });
      }
    }
  }

  private async isolated(
    caseRef: string,
    work: () => Promise<void>
  ): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.error('Billing worker failed on a case', {
        caseRef,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
}
