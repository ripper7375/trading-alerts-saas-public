/**
 * Outbox Consumer Service (Session 4A-11, File 3/5)
 *
 * The receiving end of money-service's OutboxPublisherCron (4A-8). Dispatches
 * by eventType to the ported/existing send functions, resolving the
 * recipient via `aggregateId` -> `User.id`. For every eventType, `aggregateId`
 * is the `User` who should receive the notification -- for `COMMISSION_CREDITED`
 * (F50) that is the affiliate who earned the commission, not the paying
 * subscriber; money-service's `stripe-webhook.service.ts` sets `aggregateId`
 * accordingly at emission time.
 *
 * Response-code discipline (order's own Invariants): a transient send
 * failure (Resend API error) throws so the controller 5xx's and
 * money-service's cron retries; a structurally-valid event this service
 * will never be able to act on (unknown eventType, user not found, an
 * unresolvable recipient) returns a 'skipped' status instead -- retrying
 * those would just spam the dead-letter queue with unrecoverable rows
 * forever.
 *
 * TA-T5: a paid Stripe invoice is also reported as `Subscribe` to
 * `<MARKETING_DB>` and Meta, for consented accounts only. It runs after the
 * receipt is sent and the event is marked done, and can never fail the event:
 * a 5xx there would send the receipt again.
 */

import {
  Injectable,
  InternalServerErrorException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';

import { OutboxEventDto } from './dto/outbox-event.dto';
import {
  isRemittanceEvent,
  isRemittanceReminder,
  isStaleNotice,
  remittanceNoticeOf,
} from './remittance-notices';
import {
  sendAffiliateCommissionEmail,
  sendCancellationEmail,
  sendPaymentFailedEmail,
  sendPaymentReceiptEmail,
  sendPlanSwitchScheduledEmail,
  sendPrepaidExpiringReminderEmail,
  sendResellerAdminQueueEmail,
  sendResellerAppealDecidedEmail,
  sendResellerAppealFiledEmail,
  sendResellerClaimClosedEmail,
  sendResellerCodeRedeemedEmail,
  sendResellerCodeReportedEmail,
  sendResellerCustomerWaitingEmail,
  sendSubscriptionCanceledEmail,
  sendSubscriptionResumedEmail,
  sendSubscriptionUpgradedEmail,
  sendTrialEndingReminderEmail,
} from '../email/subscription-email.util';
import {
  sendAccountClosedEmail,
  sendAccountRestoredEmail,
  sendAccountSuspendedEmail,
  sendAppealKeptEmail,
  sendAppealReceivedEmail,
  sendEmail,
  sendPayoutDetailsChangedEmail,
  sendSampleTrialEndingReminderEmail,
  sendSampleTrialStartedEmail,
  sendSubscriptionConfirmationEmail,
} from '../email/email.util';
import {
  buildReminderNotice,
  buildSampleTrialEndingNotice,
  type PayoutAccountKind,
} from '../email/i18n';
import { localeFor } from '../email/recipient-locale';
import {
  sendRemittanceEmail,
  type RemittanceNotice,
} from '../email/remittance-email.util';
import { MarketingDbService } from '../marketing/marketing-db.service';
import { describeDbError, sha256Hex } from '../marketing/marketing.util';
import { MetaSubscribeCapiService } from '../marketing/meta-subscribe-capi.service';
import { PrismaService } from '../prisma/prisma.service';
import { publishProTimeChanged } from '../realtime/pro-time-signal';
import { RedisService } from '../redis/redis.service';
import { BanGateService } from '../user-ban/ban-gate.service';
import { BarredAccountsService } from '../user-ban/barred-accounts.service';

export interface OutboxProcessResult {
  status: 'processed' | 'skipped';
  reason?: string;
}

type EmailSendResult = { success: boolean; error?: string };

/**
 * Remediation Tier 2 §6.7: money-service's publisher is at-least-once (any
 * non-2xx, a timeout, or a crash between the send and its own bookkeeping makes
 * it deliver the same event again), and every event here is an email. Each
 * event.id is therefore claimed in Redis around the send:
 *   in flight  a short lease, so a delivery that dies mid-send does not block the event for long
 *   done       kept for a week, longer than the publisher keeps retrying
 * Redis being down is not a reason to stop sending a receipt: the claim fails open.
 */
const CLAIM_KEY_PREFIX = 'outbox-consumer:event:';
const IN_FLIGHT_LEASE_SECONDS = 300;
const DONE_TTL_SECONDS = 7 * 24 * 60 * 60;

type ClaimResult = 'claimed' | 'done' | 'in-flight' | 'unavailable';

const KNOWN_EVENT_TYPES = new Set([
  'TIER_UPGRADED',
  'SUBSCRIPTION_CANCELLED',
  'SUBSCRIPTION_RESUMED',
  'SUBSCRIPTION_UPGRADED',
  'SUBSCRIPTION_DOWNGRADE_SCHEDULED',
  'PAYMENT_FAILED',
  'PAYMENT_SUCCEEDED',
  'COMMISSION_CREDITED',
  'TIER_DOWNGRADED',
  'PAYOUT_DETAILS_CHANGED',
  'TRIAL_ENDING_REMINDER',
  'PREPAID_EXPIRING_REMINDER',
  'TRANSFER_REVIEW_OVERDUE',
  // Reseller M2b. Deliberately NOT in PRICED_EVENT_TYPES: the mail prints no price.
  'RESELLER_CODE_REDEEMED',
  // Free sample trials (M3). Neither prints a price. New event types, not new
  // fields on the old ones: a consumer that does not know them skips them.
  'SAMPLE_TRIAL_STARTED',
  'SAMPLE_TRIAL_ENDING_REMINDER',
  // Claim on redeem. None prints a price or a full code.
  'RESELLER_CUSTOMER_WAITING',
  'RESELLER_CLAIM_CLOSED',
  'RESELLER_CODE_REPORTED',
  'RESELLER_ADMIN_QUEUE',
  // Problem cases: an appeal filed (admins) and decided (the buyer). No code, no price.
  'RESELLER_APPEAL_FILED',
  'RESELLER_APPEAL_DECIDED',
  // Remittance Agent M2b (payload contract: remittance-notices.ts). Not in
  // PRICED_EVENT_TYPES: the two that print a price (the retail price of the
  // pass, nothing else) check it with the rest of their payload.
  'REMITTANCE_ORDER_CONFIRMED',
  'REMITTANCE_RENEWAL_REMINDER',
  'REMITTANCE_PROVISIONAL_NOTICE',
  'REMITTANCE_ACCESS_REVOKED',
  'REMITTANCE_AGENT_NEW_PROOF',
  'REMITTANCE_AGENT_SLA_WARNING',
  'REMITTANCE_AGENT_AUTO_PAUSED',
  'REMITTANCE_ADMIN_URGENT',
]);

const REPORT_KINDS = new Set(['NOT_FOUND', 'CANCELLED', 'USED_BY_ANOTHER']);

function textOf(value: unknown, max = 40): string | null {
  return typeof value === 'string' && value !== '' && value.length <= max
    ? value
    : null;
}

function countOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : null;
}

/**
 * The claim-on-redeem notices: the send for each, or null when the payload is
 * unusable. Every value is checked here so nothing unexpected (a full code in
 * `codeLast4`, say) can reach a mail.
 */
const CLAIM_NOTICES: Partial<
  Record<
    string,
    (
      payload: Record<string, unknown>
    ) => ((email: string, name: string) => Promise<EmailSendResult>) | null
  >
> = {
  RESELLER_CUSTOMER_WAITING: (payload) => {
    const label = textOf(payload['sequenceLabel']);
    return label === null
      ? null
      : (email, name) => sendResellerCustomerWaitingEmail(email, name, label);
  },
  RESELLER_CLAIM_CLOSED: (payload) => {
    const last4 = textOf(payload['codeLast4'], 4);
    const handle = textOf(payload['partnerHandle']);
    return last4 === null || handle === null
      ? null
      : (email, name) =>
          sendResellerClaimClosedEmail(email, name, last4, handle);
  },
  RESELLER_CODE_REPORTED: (payload) => {
    const kind = textOf(payload['kind']);
    if (kind === null || !REPORT_KINDS.has(kind)) return null;
    const handle = textOf(payload['handle']);
    return (email, name) =>
      sendResellerCodeReportedEmail(email, name, kind, handle);
  },
  RESELLER_APPEAL_FILED: (payload) => {
    const handle = textOf(payload['partnerHandle']);
    return (email, name) => sendResellerAppealFiledEmail(email, name, handle);
  },
  RESELLER_APPEAL_DECIDED: (payload) => {
    const decision = textOf(payload['decision']);
    if (decision === 'REJECT') {
      return (email, name) =>
        sendResellerAppealDecidedEmail(email, name, false, null);
    }
    const days = countOf(payload['days']);
    return decision === 'GRANT' && days !== null
      ? (email, name) => sendResellerAppealDecidedEmail(email, name, true, days)
      : null;
  },
  RESELLER_ADMIN_QUEUE: (payload) => {
    const payments = countOf(payload['pendingPayments']);
    const buyers = countOf(payload['waitingBuyers']);
    return payments === null || buyers === null
      ? null
      : (email, name) =>
          sendResellerAdminQueueEmail(email, name, payments, buyers);
  },
};

/**
 * User ban (UB-2b), written by this service's own ban transaction. Each repeats the gate write,
 * which reads the account's state and so is safe to run again. A ban also alerts the other
 * administrators (order UB-3, section 5.4), and the person is e-mailed (PERSON_EMAILS).
 */
const USER_BAN_EVENT_TYPES = new Set([
  'USER_BANNED',
  'USER_UNBANNED',
  'USER_TERMINATED',
]);

/**
 * The e-mails to the person about their own suspension (order UB-4, section 5.4). Each goes only
 * while the account is still in the state the text describes: an event delivered late, after the
 * case moved on, must not say what is no longer true. A "closed" e-mail has its own event, written
 * by `BanNoticeWorker` once the undo window is over, so USER_TERMINATED mails nobody.
 */
interface PersonEmail {
  send: (
    email: string,
    name: string,
    caseRef: string
  ) => Promise<EmailSendResult>;
  /** The account states the text is true of; undefined means any. */
  accountStatus?: 'ACTIVE' | 'BANNED' | 'TERMINATED';
  /** Only while the case is OPEN or APPEALED. */
  caseStillOpen?: boolean;
}

const PERSON_EMAILS: Partial<Record<string, PersonEmail>> = {
  USER_BANNED: {
    send: sendAccountSuspendedEmail,
    accountStatus: 'BANNED',
    caseStillOpen: true,
  },
  USER_APPEAL_SUBMITTED: { send: sendAppealReceivedEmail },
  USER_APPEAL_KEPT: { send: sendAppealKeptEmail, accountStatus: 'BANNED' },
  USER_UNBANNED: { send: sendAccountRestoredEmail, accountStatus: 'ACTIVE' },
  USER_CLOSURE_NOTICE: {
    send: sendAccountClosedEmail,
    accountStatus: 'TERMINATED',
  },
};

const OPEN_CASE_STATUSES = new Set(['OPEN', 'APPEALED']);

/**
 * A mailbox that is the person's own: verified, not deleted, and not the address sign-in invents
 * for an X account that gave none (`lib/auth/auth-options.ts`).
 */
function canBeMailed(user: {
  email: string;
  emailVerified: Date | null;
  deletedAt: Date | null;
}): boolean {
  return (
    user.emailVerified !== null &&
    user.deletedAt === null &&
    !user.email.toLowerCase().endsWith('.placeholder')
  );
}

/**
 * The two events that can change a Reseller-code plan's end date (PRO
 * countdown meter, Phase 3): a code redeemed, and a plan withdrawn. Each tells
 * the user's open meters to re-read (see `signalProTimeChanged`).
 */
const PRO_TIME_SIGNAL_EVENT_TYPES = new Set([
  'RESELLER_CODE_REDEEMED',
  'TIER_DOWNGRADED',
]);

/**
 * These two e-mails print the subscriber's price, and money-service puts it in
 * the payload as `priceUsd` (USD per billing period). There is no price of this
 * service's own to fall back on, so an event without one is skipped rather than
 * sent with a wrong figure (an event queued before money-service started
 * sending it can only be one of these).
 */
const PRICED_EVENT_TYPES = new Set(['TIER_UPGRADED', 'PAYMENT_FAILED']);

function priceUsdOf(payload: Record<string, unknown>): number | null {
  const price = payload['priceUsd'];
  return typeof price === 'number' && Number.isFinite(price) && price > 0
    ? price
    : null;
}

/**
 * What the PAYOUT_DETAILS_CHANGED notice needs from money-service's payload
 * (WS-9, CODE-06A): when the details changed, when payouts to them may start,
 * and how many hours the hold is. A payload without all three readable is
 * skipped rather than sent with a wrong date.
 *
 * `accountKind` is optional in the payload: only a reseller's event needs to
 * name it, and an event without it (queued by, or emitted by, an older
 * money-service) is an affiliate's. A value that is present and unknown is
 * skipped rather than worded for the wrong account.
 */
interface PayoutNotice {
  changedAt: Date;
  holdUntil: Date;
  holdHours: number;
  accountKind: PayoutAccountKind;
}

/** How the in-app alert names each kind of account. */
const PAYOUT_ACCOUNT_NAMES: Record<PayoutAccountKind, string> = {
  AFFILIATE: 'affiliate account',
  RESELLER: 'DavinTrade reseller account',
};

function payoutNoticeOf(payload: Record<string, unknown>): PayoutNotice | null {
  const changedAt = parseDate(payload['changedAt']);
  const holdUntil = parseDate(payload['holdUntil']);
  const holdHours = payload['holdHours'];
  const rawKind = payload['accountKind'];
  const accountKind = rawKind === undefined ? 'AFFILIATE' : rawKind;
  if (
    (accountKind !== 'AFFILIATE' && accountKind !== 'RESELLER') ||
    changedAt === null ||
    holdUntil === null ||
    typeof holdHours !== 'number' ||
    !Number.isFinite(holdHours) ||
    holdHours <= 0
  ) {
    return null;
  }
  return { changedAt, holdUntil, holdHours, accountKind };
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The "subscription resumed" e-mail names the date the subscription renews
 * (`renewsAt`, set by money-service). There is no date of this service's own
 * to fall back on, so an event without a readable one is skipped rather than
 * sent with a made-up date.
 */
function renewsAtOf(payload: Record<string, unknown>): Date | null {
  const raw = payload['renewsAt'];
  if (typeof raw !== 'string') return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * `RESELLER_CODE_REDEEMED` (Reseller M2b) and `SAMPLE_TRIAL_STARTED` (free
 * sample M3): when PRO ends and how many days the code gave. Anything unreadable
 * skips the event; there is no price to fall back on, and none is ever printed.
 */
function redeemedDetailsOf(
  payload: Record<string, unknown>
): { expiresAt: Date; durationDays: number } | null {
  const raw = payload['expiresAt'];
  const days = payload['durationDays'];
  if (typeof raw !== 'string') return null;
  const expiresAt = new Date(raw);
  if (Number.isNaN(expiresAt.getTime())) return null;
  if (
    typeof days !== 'number' ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 365
  ) {
    return null;
  }
  return { expiresAt, durationDays: days };
}

/**
 * `TIER_UPGRADED` from a bank transfer paid while days were still left on an
 * earlier plan or trial: how many were kept and when PRO now ends. Anything
 * unreadable is left out (the mail is then sent without the paragraph), never a
 * reason to skip the confirmation.
 */
function carriedOf(
  payload: Record<string, unknown>
): { days: number; endsAt: Date } | null {
  const days = payload['carriedDays'];
  const endsAt = dateOf(payload, 'endsAt');
  if (
    typeof days !== 'number' ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 3650 ||
    endsAt === null
  ) {
    return null;
  }
  return { days, endsAt };
}

function dateOf(payload: Record<string, unknown>, key: string): Date | null {
  const raw = payload[key];
  if (typeof raw !== 'string') return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function usdOf(
  payload: Record<string, unknown>,
  key: string,
  allowZero: boolean
): number | null {
  const value = payload[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value > 0 || (allowZero && value === 0) ? value : null;
}

/**
 * The "upgraded to yearly" e-mail (Manage Subscription S3, W5a) prints what was
 * charged, the yearly price and the next billing date, all set by
 * money-service. There is nothing of this service's own to fall back on, so an
 * event without readable details is skipped rather than sent with made-up
 * figures. `amountChargedUsd` may be 0: the switch was made in a free trial.
 */
function upgradeDetailsOf(payload: Record<string, unknown>): {
  amountCharged: number;
  yearlyPriceUsd: number;
  nextBillingDate: Date;
  inTrial: boolean;
} | null {
  const amountCharged = usdOf(payload, 'amountChargedUsd', true);
  const yearlyPriceUsd = usdOf(payload, 'yearlyPriceUsd', false);
  const nextBillingDate = dateOf(payload, 'nextBillingDate');
  if (
    amountCharged === null ||
    yearlyPriceUsd === null ||
    nextBillingDate === null
  ) {
    return null;
  }
  return {
    amountCharged,
    yearlyPriceUsd,
    nextBillingDate,
    inTrial: payload['inTrial'] === true,
  };
}

/** The "switch to monthly scheduled" e-mail: the switch date and monthly price. */
function switchDetailsOf(payload: Record<string, unknown>): {
  effectiveAt: Date;
  monthlyPriceUsd: number;
} | null {
  const effectiveAt = dateOf(payload, 'effectiveAt');
  const monthlyPriceUsd = usdOf(payload, 'monthlyPriceUsd', false);
  if (effectiveAt === null || monthlyPriceUsd === null) return null;
  return { effectiveAt, monthlyPriceUsd };
}

interface PaidInvoice {
  invoiceId: string;
  amountPaid: number;
  currency: string;
}

/**
 * The Stripe invoice a PAYMENT_SUCCEEDED event describes, or `null` when there
 * is nothing to report: another provider, nothing paid, or an event from before
 * money-service sent `invoiceId` and `currency`. A missing figure is never
 * guessed.
 */
function paidStripeInvoiceOf(
  payload: Record<string, unknown>
): PaidInvoice | null {
  const invoiceId = payload['invoiceId'];
  const currency = payload['currency'];
  const amountPaid = usdOf(payload, 'amountPaidUsd', false);
  if (
    payload['provider'] !== 'STRIPE' ||
    typeof invoiceId !== 'string' ||
    invoiceId === '' ||
    typeof currency !== 'string' ||
    amountPaid === null
  ) {
    return null;
  }
  return { invoiceId, amountPaid, currency };
}

/**
 * The payment reminders (WP-B4): which one, and the date it is about. The
 * payload key says what the date is (`endsAt` of a trial, `expiresAt` of a
 * paid period). `null` for any other event.
 */
const REMINDER_EVENTS: Record<
  string,
  { kind: ReminderKind; key: 'endsAt' | 'expiresAt' }
> = {
  TRIAL_ENDING_REMINDER: { kind: 'trial', key: 'endsAt' },
  SAMPLE_TRIAL_ENDING_REMINDER: { kind: 'sample_trial', key: 'endsAt' },
  PREPAID_EXPIRING_REMINDER: { kind: 'renewal', key: 'expiresAt' },
};

type ReminderKind = 'trial' | 'sample_trial' | 'renewal';

interface Reminder {
  kind: ReminderKind;
  endsAt: Date;
}

/** `DT` + ten characters, as the web app makes them (order-reference.ts). */
const ORDER_REFERENCE = /^DT[2-9A-HJKMNP-Z]{10}$/;

/** money-service's publisher aborts a delivery after 15 s. */
const SUBSCRIBE_REPORT_BUDGET_MS = 8_000;
/** The same limit: what is still unsent of a ban alert after this goes on in the background. */
const BAN_ALERT_BUDGET_MS = 8_000;

/** A case reference, as `UserBanService` makes them. It is put into a link and an e-mail. */
const BAN_CASE_REF = /^BC-[0-9A-HJKMNP-TV-Z]{6}$/;

/** What an administrator is told about a case. Nothing about the person, and none of their words. */
interface CaseAlert {
  /** Named in the warnings. */
  kind: 'ban' | 'appeal';
  /** Added to the case's address: one notification per administrator and address. */
  query: '' | '?appeal=1';
  title: string;
  body: (caseRef: string) => string;
  subject: (caseRef: string) => string;
  /** The first paragraph of the e-mail. */
  lead: (caseRef: string) => string;
  /** An administrator needs no word of their own ban; an appeal is news to every one of them. */
  skipBannedBy: boolean;
}

const BAN_ALERT: CaseAlert = {
  kind: 'ban',
  query: '',
  title: 'Account banned',
  body: (caseRef) => `Case ${caseRef} was opened. Open it to review.`,
  subject: (caseRef) => `Account banned: case ${caseRef}`,
  lead: (caseRef) =>
    `An account was banned. The case is <strong>${caseRef}</strong>.`,
  skipBannedBy: true,
};

const APPEAL_ALERT: CaseAlert = {
  kind: 'appeal',
  query: '?appeal=1',
  title: 'Appeal received',
  body: (caseRef) =>
    `An appeal arrived for case ${caseRef}. Open it to answer.`,
  subject: (caseRef) => `Appeal received: case ${caseRef}`,
  lead: (caseRef) =>
    `An appeal arrived. The case is <strong>${caseRef}</strong>.`,
  skipBannedBy: false,
};

/** Waits for `work`, which must not reject, for at most `ms`; it then runs on. */
async function withinBudget(work: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    work,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
}

/**
 * The billing period an e-mail names, from an outbox payload: monthly when the
 * payload has none (an event from before money-service sent one) or one this
 * service does not know.
 */
function billingPeriodOf(
  value: unknown
): 'monthly' | 'four_month' | 'yearly' | 'three_day' {
  return value === 'yearly' || value === 'four_month' || value === 'three_day'
    ? value
    : 'monthly';
}

@Injectable()
export class OutboxConsumerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly marketingDb: MarketingDbService,
    private readonly subscribeCapi: MetaSubscribeCapiService,
    // Optional only for tests that build the class by hand; the module always provides both
    // (user-ban.wiring.spec.ts).
    @Optional() private readonly banGate?: BanGateService,
    @Optional() private readonly barred?: BarredAccountsService
  ) {}

  private claimKey(eventId: string): string {
    return `${CLAIM_KEY_PREFIX}${eventId}`;
  }

  private async claim(eventId: string): Promise<ClaimResult> {
    try {
      const client = this.redis.getClient();
      const key = this.claimKey(eventId);
      const won = await client.set(
        key,
        'in-flight',
        'EX',
        IN_FLIGHT_LEASE_SECONDS,
        'NX'
      );
      if (won === 'OK') return 'claimed';
      return (await client.get(key)) === 'done' ? 'done' : 'in-flight';
    } catch (error) {
      console.warn('[Outbox] Idempotency claim unavailable, sending anyway', {
        outboxEventId: eventId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      return 'unavailable';
    }
  }

  private async markDone(eventId: string): Promise<void> {
    try {
      await this.redis
        .getClient()
        .set(this.claimKey(eventId), 'done', 'EX', DONE_TTL_SECONDS);
    } catch (error) {
      console.warn('[Outbox] Could not record the event as done', {
        outboxEventId: eventId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  private async release(eventId: string): Promise<void> {
    try {
      await this.redis.getClient().del(this.claimKey(eventId));
    } catch (error) {
      console.warn('[Outbox] Could not release the event claim', {
        outboxEventId: eventId,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  async processEvent(event: OutboxEventDto): Promise<OutboxProcessResult> {
    if (USER_BAN_EVENT_TYPES.has(event.eventType)) {
      // A failure throws: the publisher gets a 5xx and delivers again.
      await this.banGate?.sync(event.aggregateId);
      // The gate first: the alert is only news, and no failure of it fails the delivery.
      if (event.eventType === 'USER_BANNED') {
        await withinBudget(
          this.alertAdmins(event, BAN_ALERT),
          BAN_ALERT_BUDGET_MS
        );
      }
      await this.emailThePerson(event);
      return { status: 'processed' };
    }

    // An appeal changes nothing about who may sign in, so the gate is left alone.
    if (event.eventType === 'USER_APPEAL_SUBMITTED') {
      await withinBudget(
        this.alertAdmins(event, APPEAL_ALERT),
        BAN_ALERT_BUDGET_MS
      );
      await this.emailThePerson(event);
      return { status: 'processed' };
    }
    // Nothing but the e-mail: the account does not change.
    if (
      event.eventType === 'USER_APPEAL_KEPT' ||
      event.eventType === 'USER_CLOSURE_NOTICE'
    ) {
      await this.emailThePerson(event);
      return { status: 'processed' };
    }

    if (!KNOWN_EVENT_TYPES.has(event.eventType)) {
      // Forward-compatible: money-service may ship a new eventType before
      // this consumer knows about it. Never 500/retry-storm for that --
      // a future release adds the case, not a retry.
      console.warn('[Outbox] Unrecognized eventType, skipping', {
        outboxEventId: event.id,
        eventType: event.eventType,
      });
      return { status: 'skipped', reason: 'unrecognized-event-type' };
    }

    // Before any payload check, claim or e-mail work: the end date moved
    // whether or not the e-mail can be built, and the signal must never wait
    // for, or change, what happens to the e-mail.
    if (PRO_TIME_SIGNAL_EVENT_TYPES.has(event.eventType)) {
      this.signalProTimeChanged(event);
    }

    // For the operator, not for a user: `aggregateId` is an order.
    if (event.eventType === 'TRANSFER_REVIEW_OVERDUE') {
      return this.alertOverdueReview(event);
    }

    const priceUsd = priceUsdOf(event.payload);
    if (PRICED_EVENT_TYPES.has(event.eventType) && priceUsd === null) {
      console.warn('[Outbox] Event has no usable priceUsd, skipping', {
        outboxEventId: event.id,
        eventType: event.eventType,
      });
      return { status: 'skipped', reason: 'missing-price' };
    }

    const isPayoutEvent = event.eventType === 'PAYOUT_DETAILS_CHANGED';
    const payoutNotice = isPayoutEvent ? payoutNoticeOf(event.payload) : null;
    if (isPayoutEvent && payoutNotice === null) {
      console.warn(
        '[Outbox] Event has no usable dates, hold length or account kind, skipping',
        { outboxEventId: event.id, eventType: event.eventType }
      );
      return { status: 'skipped', reason: 'invalid-payload' };
    }

    if (
      event.eventType === 'SUBSCRIPTION_RESUMED' &&
      renewsAtOf(event.payload) === null
    ) {
      console.warn('[Outbox] Event has no usable renewsAt, skipping', {
        outboxEventId: event.id,
        eventType: event.eventType,
      });
      return { status: 'skipped', reason: 'missing-renews-at' };
    }

    if (
      (event.eventType === 'RESELLER_CODE_REDEEMED' ||
        event.eventType === 'SAMPLE_TRIAL_STARTED') &&
      redeemedDetailsOf(event.payload) === null
    ) {
      console.warn('[Outbox] Event has no usable details, skipping', {
        outboxEventId: event.id,
        eventType: event.eventType,
      });
      return { status: 'skipped', reason: 'invalid-payload' };
    }

    // A welcome delivered after the sample ended (a publisher that was off for
    // days) would say it is still running.
    const sampleStarted =
      event.eventType === 'SAMPLE_TRIAL_STARTED'
        ? redeemedDetailsOf(event.payload)
        : null;
    if (sampleStarted && sampleStarted.expiresAt.getTime() <= Date.now()) {
      return { status: 'skipped', reason: 'stale-sample' };
    }

    if (
      event.eventType === 'SUBSCRIPTION_UPGRADED' &&
      upgradeDetailsOf(event.payload) === null
    ) {
      console.warn('[Outbox] Event has no usable details, skipping', {
        outboxEventId: event.id,
        eventType: event.eventType,
      });
      return { status: 'skipped', reason: 'missing-upgrade-details' };
    }

    if (
      event.eventType === 'SUBSCRIPTION_DOWNGRADE_SCHEDULED' &&
      switchDetailsOf(event.payload) === null
    ) {
      console.warn('[Outbox] Event has no usable details, skipping', {
        outboxEventId: event.id,
        eventType: event.eventType,
      });
      return { status: 'skipped', reason: 'missing-switch-details' };
    }

    const claimNotice = CLAIM_NOTICES[event.eventType];
    const sendClaimNotice = claimNotice ? claimNotice(event.payload) : null;
    if (claimNotice && !sendClaimNotice) {
      console.warn('[Outbox] Event has no usable details, skipping', {
        outboxEventId: event.id,
        eventType: event.eventType,
      });
      return { status: 'skipped', reason: 'invalid-payload' };
    }

    const reminderEvent = REMINDER_EVENTS[event.eventType];
    let reminder: Reminder | null = null;
    if (reminderEvent) {
      const endsAt = dateOf(event.payload, reminderEvent.key);
      if (endsAt === null) {
        console.warn('[Outbox] Event has no usable date, skipping', {
          outboxEventId: event.id,
          eventType: event.eventType,
        });
        return { status: 'skipped', reason: 'invalid-payload' };
      }
      // A reminder delivered after its date would only be wrong.
      if (endsAt.getTime() <= Date.now()) {
        return { status: 'skipped', reason: 'stale-reminder' };
      }
      // A banned account gets no reminder (design §9.3). Receipts and other money events go on.
      if (await this.barred?.isBarred(event.aggregateId)) {
        return { status: 'skipped', reason: 'account-not-active' };
      }
      reminder = { kind: reminderEvent.kind, endsAt };
    }

    let remittance: RemittanceNotice | null = null;
    if (isRemittanceEvent(event.eventType)) {
      remittance = remittanceNoticeOf(event.eventType, event.payload);
      if (remittance === null) {
        console.warn('[Outbox] Event has no usable details, skipping', {
          outboxEventId: event.id,
          eventType: event.eventType,
        });
        return { status: 'skipped', reason: 'invalid-payload' };
      }
      if (isStaleNotice(remittance, Date.now())) {
        return { status: 'skipped', reason: 'stale-notice' };
      }
      if (
        isRemittanceReminder(remittance) &&
        (await this.barred?.isBarred(event.aggregateId))
      ) {
        return { status: 'skipped', reason: 'account-not-active' };
      }
    }

    const user = await this.prisma.user.findUnique({
      where: { id: event.aggregateId },
      select: { email: true, name: true },
    });

    if (!user || !user.email) {
      console.warn('[Outbox] User not found for outbox event, skipping', {
        outboxEventId: event.id,
        aggregateId: event.aggregateId,
      });
      return { status: 'skipped', reason: 'user-not-found' };
    }

    const email = user.email;
    const name = user.name ?? 'User';
    const payload = event.payload;

    const claim = await this.claim(event.id);
    if (claim === 'done') {
      // The publisher delivered this event before and we sent its email.
      return { status: 'skipped', reason: 'duplicate' };
    }
    if (claim === 'in-flight') {
      // Another delivery of the same event is sending right now. A 5xx makes the
      // publisher retry later: if that send fails, the retry sends it; if it
      // succeeds, the retry finds the event done.
      throw new ServiceUnavailableException(
        'Outbox event is already being delivered'
      );
    }

    try {
      let result: EmailSendResult;
      if (remittance) {
        result = await sendRemittanceEmail(email, name, remittance);
      } else if (sendClaimNotice) {
        result = await sendClaimNotice(email, name);
      } else {
        result = await this.dispatch(
          event.eventType,
          email,
          name,
          payload,
          priceUsd,
          payoutNotice,
          reminder
        );
      }

      if (!result.success) {
        throw new InternalServerErrorException(
          result.error ?? 'Email send failed'
        );
      }
    } catch (error) {
      // Free the claim so the publisher's retry can send it.
      if (claim === 'claimed') await this.release(event.id);
      throw error;
    }

    // The in-app alert goes after the e-mail and never fails the event: a
    // retry would send the e-mail a second time.
    if (payoutNotice) {
      await this.recordPayoutAlert(event, payoutNotice);
    }
    if (reminder) {
      await this.recordReminderNotice(event, email, reminder);
    }

    if (claim === 'claimed') await this.markDone(event.id);

    const paidInvoice =
      event.eventType === 'PAYMENT_SUCCEEDED'
        ? paidStripeInvoiceOf(payload)
        : null;
    if (paidInvoice) {
      await withinBudget(
        this.reportSubscribe(event, email, paidInvoice),
        SUBSCRIBE_REPORT_BUDGET_MS
      );
    }
    return { status: 'processed' };
  }

  /**
   * The person's e-mail for a suspension event (PERSON_EMAILS), in their saved language. Sent once
   * per event under its own claim, so a retry that only repeats the e-mail does not repeat the
   * administrators' alert. A send that fails rejects, and the publisher delivers again.
   */
  private async emailThePerson(event: OutboxEventDto): Promise<void> {
    const mail = PERSON_EMAILS[event.eventType];
    if (!mail) return;
    const caseRef = event.payload['caseRef'];
    if (typeof caseRef !== 'string' || !BAN_CASE_REF.test(caseRef)) {
      console.warn('[Outbox] Event has no usable caseRef, no e-mail', {
        outboxEventId: event.id,
        eventType: event.eventType,
      });
      return;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: event.aggregateId },
      select: {
        email: true,
        name: true,
        emailVerified: true,
        deletedAt: true,
        accountStatus: true,
      },
    });
    if (!user || !canBeMailed(user)) return;
    if (mail.accountStatus && user.accountStatus !== mail.accountStatus) return;
    if (mail.caseStillOpen) {
      const banCase = await this.prisma.userBanCase.findUnique({
        where: { ref: caseRef },
        select: { status: true },
      });
      if (!banCase || !OPEN_CASE_STATUSES.has(banCase.status)) return;
    }

    const delivery = `${event.id}:person`;
    const claim = await this.claim(delivery);
    if (claim === 'done') return;
    if (claim === 'in-flight') {
      throw new ServiceUnavailableException(
        'Outbox event is already being delivered'
      );
    }
    try {
      const result = await mail.send(user.email, user.name ?? 'User', caseRef);
      if (!result.success) {
        throw new InternalServerErrorException(
          result.error ?? 'Email send failed'
        );
      }
    } catch (error) {
      if (claim === 'claimed') await this.release(delivery);
      throw error;
    }
    if (claim === 'claimed') await this.markDone(delivery);
  }

  /**
   * The administrators hear of a case: a notification and a plain English e-mail with the case
   * and its link, nothing about the person (order UB-3, K8 and UB3-12; order UB-4). A ban is not
   * told to the one who made it. Once per case and kind. Never rejects.
   */
  private async alertAdmins(
    event: OutboxEventDto,
    alert: CaseAlert
  ): Promise<void> {
    const caseRef = event.payload['caseRef'];
    if (typeof caseRef !== 'string' || !BAN_CASE_REF.test(caseRef)) {
      console.warn(
        `[Outbox] Event has no usable caseRef, no ${alert.kind} alert`,
        {
          outboxEventId: event.id,
        }
      );
      return;
    }

    const claim = await this.claim(event.id);
    // Alerted already, or another delivery of this event is doing it now.
    if (claim === 'done' || claim === 'in-flight') return;

    let complete = false;
    try {
      const banCase = await this.prisma.userBanCase.findUnique({
        where: { ref: caseRef },
        select: { bannedBy: true },
      });
      if (!banCase) {
        console.warn(`[Outbox] Event names no case, no ${alert.kind} alert`, {
          outboxEventId: event.id,
        });
        return;
      }
      // `bannedBy` is empty for a ban no administrator made: then all are told.
      const skipped = alert.skipBannedBy ? banCase.bannedBy : null;
      const admins = await this.prisma.user.findMany({
        where: {
          role: 'ADMIN',
          isActive: true,
          deletedAt: null,
          ...(skipped ? { id: { not: skipped } } : {}),
        },
        select: { id: true, email: true },
      });
      for (const admin of admins) {
        await this.alertAdmin(event.id, caseRef, admin, alert);
      }
      complete = true;
    } catch (error) {
      console.warn(
        `[Outbox] Could not alert the administrators of the ${alert.kind}`,
        {
          outboxEventId: event.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        }
      );
    } finally {
      if (claim === 'claimed') {
        await (complete ? this.markDone(event.id) : this.release(event.id));
      }
    }
  }

  /** The notification decides whether this administrator was told of it before. */
  private async alertAdmin(
    outboxEventId: string,
    caseRef: string,
    admin: { id: string; email: string },
    alert: CaseAlert
  ): Promise<void> {
    const link = `/admin/user-ban/${caseRef}${alert.query}`;
    const warn = (what: string, error: unknown): void => {
      console.warn(`[Outbox] Could not ${what}`, {
        outboxEventId,
        adminId: admin.id,
        error: error instanceof Error ? error.message : String(error),
      });
    };

    try {
      const told = await this.prisma.notification.findFirst({
        where: { userId: admin.id, type: 'SYSTEM', link },
        select: { id: true },
      });
      if (told) return;
      await this.prisma.notification.create({
        data: {
          userId: admin.id,
          type: 'SYSTEM',
          priority: 'HIGH',
          title: alert.title,
          body: alert.body(caseRef),
          link,
        },
      });
    } catch (error) {
      warn(`write the ${alert.kind} notification`, error);
    }

    try {
      const base = (process.env['NEXTAUTH_URL'] ?? '').replace(/\/+$/, '');
      const result = await sendEmail(
        admin.email,
        alert.subject(caseRef),
        `<p>${alert.lead(caseRef)}</p>` +
          `<p><a href="${base}${link}">Review it</a></p>`
      );
      if (!result.success) warn(`send the ${alert.kind} e-mail`, result.error);
    } catch (error) {
      warn(`send the ${alert.kind} e-mail`, error);
    }
  }

  /**
   * Tells the user's open PRO countdown meters to re-read now: a no-data
   * message on a Redis channel that the realtime gateway relays to the user's
   * room. Fire and forget: it is not awaited, a rejection or a throw is only
   * logged (event id and error name, never the payload), and nothing about it
   * can fail, delay or repeat the e-mail. A redelivered event signals again,
   * which is harmless.
   */
  private signalProTimeChanged(event: OutboxEventDto): void {
    if (typeof event.aggregateId !== 'string' || event.aggregateId === '') {
      return;
    }
    const warn = (error: unknown): void => {
      console.warn('[Outbox] Could not signal the PRO countdown', {
        outboxEventId: event.id,
        error: error instanceof Error ? error.name : 'Unknown error',
      });
    };
    try {
      void Promise.resolve(
        publishProTimeChanged(this.redis.getClient(), event.aggregateId)
      ).catch(warn);
    } catch (error) {
      warn(error);
    }
  }

  /**
   * The database decides whether this is a consented first paid invoice; only
   * then does Meta hear of it. `<MARKETING_DB>` receives hashes, never the user
   * id, the address or the invoice id. Never rejects.
   */
  private async reportSubscribe(
    event: OutboxEventDto,
    email: string,
    invoice: PaidInvoice
  ): Promise<void> {
    try {
      const externalIdHash = sha256Hex(event.aggregateId);
      const eventId = `Subscribe:${sha256Hex(invoice.invoiceId)}`;
      const result = await this.marketingDb.recordSubscribe({
        externalIdHash,
        eventId,
        valueUsd: invoice.amountPaid,
        currency: invoice.currency,
      });
      if (!result?.capiDue) return;
      await this.subscribeCapi.sendSubscribeCapi({
        eventId,
        externalIdHash,
        email,
        amountPaid: invoice.amountPaid,
        currency: invoice.currency,
        sourceDomain: result.sourceDomain,
        countryCode: result.countryCode,
        fbp: result.fbp,
        fbc: result.fbc,
      });
    } catch (error) {
      console.warn('[Outbox] Subscribe tracking failed', {
        outboxEventId: event.id,
        error: describeDbError(error),
      });
    }
  }

  /**
   * The in-app side of the PAYOUT_DETAILS_CHANGED notice: a SecurityAlert on
   * the account (shown at /settings/security/activity). Title and message are
   * stored in English, as for every existing alert; the page labels the type
   * in the reader's language. Nothing about the bank account is stored.
   */
  private async recordPayoutAlert(
    event: OutboxEventDto,
    notice: PayoutNotice
  ): Promise<void> {
    try {
      await this.prisma.securityAlert.create({
        data: {
          userId: event.aggregateId,
          type: 'PAYOUT_DETAILS_CHANGED',
          title: 'Payout Details Changed',
          message: `Payout details were added or changed on your ${PAYOUT_ACCOUNT_NAMES[notice.accountKind]}. Payouts to them are on hold for ${notice.holdHours} hours. If this was not you, secure your account now.`,
          emailSent: true,
          emailSentAt: new Date(),
        },
      });
    } catch (error) {
      console.warn('[Outbox] Could not write the payout-details alert', {
        outboxEventId: event.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  /**
   * A slip has waited 12 hours: the customer has paid and a no-card trial keeps
   * PRO for only 24. Mailed to `ADMIN_NOTIFY_EMAIL`, in English, with the order
   * reference and no personal data.
   */
  private async alertOverdueReview(
    event: OutboxEventDto
  ): Promise<OutboxProcessResult> {
    const reference = event.payload['reference'];
    if (typeof reference !== 'string' || !ORDER_REFERENCE.test(reference)) {
      return { status: 'skipped', reason: 'invalid-payload' };
    }
    const to = process.env['ADMIN_NOTIFY_EMAIL']?.trim();
    if (!to) {
      console.warn(
        '[Outbox] A slip is overdue and ADMIN_NOTIFY_EMAIL is not set',
        { outboxEventId: event.id, reference }
      );
      return { status: 'skipped', reason: 'no-admin-address' };
    }

    const claim = await this.claim(event.id);
    if (claim === 'done') return { status: 'skipped', reason: 'duplicate' };
    if (claim === 'in-flight') {
      throw new ServiceUnavailableException(
        'Outbox event is already being delivered'
      );
    }

    const base = (process.env['NEXTAUTH_URL'] ?? '').replace(/\/+$/, '');
    try {
      const result = await sendEmail(
        to,
        `Transfer slip still waiting after 12 hours: ${reference}`,
        `<p>The payment slip for order <strong>${reference}</strong> has not been decided.</p>` +
          '<p>The customer has paid. A trial keeps PRO for 24 hours after the slip was sent.</p>' +
          `<p><a href="${base}/admin/payments/transfers">Review it</a></p>`
      );
      if (!result.success) {
        throw new InternalServerErrorException(
          result.error ?? 'Email send failed'
        );
      }
    } catch (error) {
      if (claim === 'claimed') await this.release(event.id);
      throw error;
    }
    if (claim === 'claimed') await this.markDone(event.id);
    return { status: 'processed' };
  }

  /**
   * The in-app side of a payment reminder, in the reader's language. Like the
   * payout alert it follows the e-mail and never fails the event.
   */
  private async recordReminderNotice(
    event: OutboxEventDto,
    email: string,
    reminder: Reminder
  ): Promise<void> {
    try {
      const locale = await localeFor(email, undefined);
      // A sample's notice opens the redeem page, not the transfer page.
      const notice =
        reminder.kind === 'sample_trial'
          ? buildSampleTrialEndingNotice(locale, reminder.endsAt)
          : buildReminderNotice(locale, reminder.kind, reminder.endsAt);
      await this.prisma.notification.create({
        data: {
          userId: event.aggregateId,
          type: 'SUBSCRIPTION',
          priority: 'HIGH',
          ...notice,
        },
      });
    } catch (error) {
      console.warn('[Outbox] Could not write the reminder notification', {
        outboxEventId: event.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }

  private async dispatch(
    eventType: string,
    email: string,
    name: string,
    payload: Record<string, unknown>,
    priceUsd: number | null,
    payoutNotice: PayoutNotice | null,
    reminder: Reminder | null
  ): Promise<EmailSendResult> {
    switch (eventType) {
      case 'TRIAL_ENDING_REMINDER':
      case 'SAMPLE_TRIAL_ENDING_REMINDER':
      case 'PREPAID_EXPIRING_REMINDER': {
        // processEvent skipped the event already when the date is unusable.
        if (reminder === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without a date`
          );
        }
        switch (reminder.kind) {
          case 'trial':
            return sendTrialEndingReminderEmail(email, name, reminder.endsAt);
          case 'sample_trial':
            return sendSampleTrialEndingReminderEmail(
              email,
              name,
              reminder.endsAt
            );
          case 'renewal':
            return sendPrepaidExpiringReminderEmail(
              email,
              name,
              reminder.endsAt
            );
        }
      }
      case 'TIER_UPGRADED': {
        // processEvent skipped the event already when priceUsd is missing.
        if (priceUsd === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without a priceUsd`
          );
        }
        // An event without a billingPeriod (one from before money-service
        // sent it) is shown as monthly rather than rejected.
        const billingPeriod = billingPeriodOf(payload['billingPeriod']);
        // A bank transfer is charged in full at once (no card, no free trial),
        // and may start after days the customer still had: say so.
        const carry = carriedOf(payload);
        const isTransfer = payload['provider'] === 'BANK_TRANSFER';
        // D-5: a card checkout that attached no new trial must not promise one.
        // Only an explicit `false`: an event from before money-service sent
        // `newTrial` is shown as it always was.
        const noTrial = isTransfer || payload['newTrial'] === false;
        if (!carry && !noTrial) {
          return sendSubscriptionConfirmationEmail(
            email,
            name,
            'PRO',
            billingPeriod,
            priceUsd
          );
        }
        return sendSubscriptionConfirmationEmail(
          email,
          name,
          'PRO',
          billingPeriod,
          priceUsd,
          undefined,
          {
            ...(carry && { carry }),
            ...(noTrial && { showTrial: false }),
          }
        );
      }
      case 'SUBSCRIPTION_CANCELLED': {
        // Discriminator per this order's own Design decisions: cancelAt
        // present -> the Stripe-webhook path (stripe-webhook.service.ts:281,
        // 4-arg template); absent -> the user-initiated path
        // (stripe-subscription.controller.ts:112, 2-arg template). Plan is
        // hardcoded 'PRO' matching the monolith's own original caller
        // (lib/stripe/webhook-handlers.ts:269) -- this event only ever
        // fires on a PRO subscription being canceled.
        const cancelAt = payload['cancelAt'];
        if (typeof cancelAt === 'string') {
          return sendSubscriptionCanceledEmail(
            email,
            name,
            'PRO',
            new Date(cancelAt)
          );
        }
        return sendCancellationEmail(email, name);
      }
      case 'SUBSCRIPTION_RESUMED': {
        // Manage Subscription S2 (W4): a scheduled cancellation was withdrawn.
        // processEvent skipped the event already when `renewsAt` is missing.
        const renewsAt = renewsAtOf(payload);
        if (renewsAt === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without a renewsAt`
          );
        }
        return sendSubscriptionResumedEmail(email, name, 'PRO', renewsAt);
      }
      case 'SAMPLE_TRIAL_STARTED': {
        // processEvent skipped the event already when the payload is unusable.
        // The payload also carries `codeLast4`, which the mail does not print.
        const details = redeemedDetailsOf(payload);
        if (details === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without details`
          );
        }
        return sendSampleTrialStartedEmail(email, name, {
          days: details.durationDays,
          expiresAt: details.expiresAt,
        });
      }
      case 'RESELLER_CODE_REDEEMED': {
        // Reseller M2b: the localized "pass activated" mail. processEvent
        // skipped the event already when the payload is unusable. The payload
        // also carries `codeLast4`, which the mail does not print.
        const details = redeemedDetailsOf(payload);
        if (details === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without details`
          );
        }
        return sendResellerCodeRedeemedEmail(
          email,
          name,
          details.durationDays,
          details.expiresAt
        );
      }
      case 'SUBSCRIPTION_UPGRADED': {
        // Manage Subscription S3 (W5a). processEvent skipped the event already
        // when its details are missing.
        const details = upgradeDetailsOf(payload);
        if (details === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without details`
          );
        }
        return sendSubscriptionUpgradedEmail(
          email,
          name,
          'PRO',
          details.amountCharged,
          details.yearlyPriceUsd,
          details.nextBillingDate,
          details.inTrial
        );
      }
      case 'SUBSCRIPTION_DOWNGRADE_SCHEDULED': {
        // Manage Subscription S3 (W5b).
        const details = switchDetailsOf(payload);
        if (details === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without details`
          );
        }
        return sendPlanSwitchScheduledEmail(
          email,
          name,
          'PRO',
          details.effectiveAt,
          details.monthlyPriceUsd
        );
      }
      case 'TIER_DOWNGRADED':
        // Design decisions point 3: reuse the cancellation copy -- no
        // monolith precedent exists for this event (the downgrade cron
        // never sent email before this session).
        return sendCancellationEmail(email, name);
      case 'PAYMENT_FAILED': {
        if (priceUsd === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without a priceUsd`
          );
        }
        const reason =
          typeof payload['failureReason'] === 'string'
            ? (payload['failureReason'] as string)
            : 'Payment method declined';
        const billingPeriod = billingPeriodOf(payload['billingPeriod']);
        return sendPaymentFailedEmail(
          email,
          name,
          reason,
          priceUsd,
          billingPeriod,
          undefined,
          payload['monthlyAtRisk'] === true
        );
      }
      case 'PAYMENT_SUCCEEDED': {
        const amount =
          typeof payload['amountPaidUsd'] === 'number'
            ? (payload['amountPaidUsd'] as number)
            : 0;
        const nextBillingDate =
          typeof payload['nextBillingDate'] === 'string'
            ? new Date(payload['nextBillingDate'] as string)
            : new Date();
        return sendPaymentReceiptEmail(email, name, amount, nextBillingDate);
      }
      case 'COMMISSION_CREDITED': {
        const code =
          typeof payload['code'] === 'string'
            ? (payload['code'] as string)
            : '';
        const commissionAmount =
          typeof payload['commissionAmount'] === 'number'
            ? (payload['commissionAmount'] as number)
            : 0;
        const totalEarnings =
          typeof payload['totalEarnings'] === 'number'
            ? (payload['totalEarnings'] as number)
            : 0;
        return sendAffiliateCommissionEmail(
          email,
          name,
          code,
          commissionAmount,
          totalEarnings
        );
      }
      case 'PAYOUT_DETAILS_CHANGED': {
        // processEvent skipped the event already when the payload is unusable.
        if (payoutNotice === null) {
          throw new InternalServerErrorException(
            `${eventType} reached dispatch without a usable payload`
          );
        }
        return sendPayoutDetailsChangedEmail(email, name, payoutNotice);
      }
      default:
        // Unreachable: KNOWN_EVENT_TYPES already filtered to exactly this
        // set. Kept as a defensive throw rather than a silent fallthrough.
        throw new InternalServerErrorException(
          `Unhandled known eventType '${eventType}'`
        );
    }
  }
}
