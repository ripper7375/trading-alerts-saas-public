// Ported from lib/email/subscription-emails.ts (Session 4A-11, Slice 5).
// 5 of the SOURCE's 8 functions are ported (signatures unchanged):
// cancellation, payment-failed, payment-receipt, subscription-canceled,
// affiliate-commission. Two are deliberately NOT ported:
// - getUpgradeEmailTemplate/sendUpgradeEmail: confirmed dead code in the
//   monolith itself (zero call sites anywhere in app/ or lib/) -- porting
//   dead code would just move the deadness, not preserve behavior.
// - getRenewalReminderEmailTemplate/sendRenewalReminderEmail: no
//   OutboxEvent eventType exists that would trigger it (a proactive
//   reminder-before-expiry email, not a reaction to a state-change event) --
//   out of Slice 5's own event-reaction scope.
//
// Each one is written in the recipient's own language and formats. The HTML
// comes from ./i18n (a byte-for-byte mirror of the monolith's
// lib/email/i18n/); a sender takes an optional trailing `locale` and, without
// one, asks the registered resolver (see ./recipient-locale). The outbox
// consumer calls these with no request in flight, so it reads what the
// recipient saved in Settings and falls back to English.

import { sendEmail } from './email.util';
import {
  buildAffiliateCommissionEmail,
  buildCancellationEmail,
  buildPaymentFailedEmail,
  buildPaymentReceiptEmail,
  buildPlanSwitchScheduledEmail,
  buildPrepaidExpiringReminderEmail,
  buildResellerAdminQueueEmail,
  buildResellerAppealDecidedEmail,
  buildResellerAppealFiledEmail,
  buildResellerClaimClosedEmail,
  buildResellerCodeRedeemedEmail,
  buildResellerCodeReportedEmail,
  buildResellerCustomerWaitingEmail,
  buildSubscriptionCanceledEmail,
  buildSubscriptionResumedEmail,
  buildSubscriptionUpgradedEmail,
  buildTrialEndingReminderEmail,
  DEFAULT_EMAIL_LOCALE,
  type BuiltEmail,
  type EmailLocale,
} from './i18n';
import { localeFor } from './recipient-locale';

type EmailTemplate = BuiltEmail;

export interface EmailResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

/**
 * Generate cancellation confirmation email template
 *
 * @param name - User's display name
 * @param locale - Reader's language and formats (English when omitted)
 * @returns Email template with subject, HTML, and text content
 */
export function getCancellationEmailTemplate(
  name: string,
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE
): EmailTemplate {
  return buildCancellationEmail(locale, { name });
}

/**
 * Generate payment failed email template
 *
 * @param name - User's display name
 * @param reason - Failure reason from Stripe
 * @param price - The subscriber's price per billing period (USD)
 * @param billingPeriod - 'monthly', 'four_month', 'yearly' or 'three_day'
 * @param locale - Reader's language and formats (English when omitted)
 * @param monthlyAtRisk - Add the warning that monthly billing may not come back
 * @returns Email template with subject, HTML, and text content
 */
export function getPaymentFailedEmailTemplate(
  name: string,
  reason: string,
  price: number,
  billingPeriod: 'monthly' | 'four_month' | 'yearly' | 'three_day' = 'monthly',
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE,
  monthlyAtRisk = false
): EmailTemplate {
  return buildPaymentFailedEmail(locale, {
    name,
    reason,
    price,
    billingPeriod,
    monthlyAtRisk,
  });
}

/**
 * Generate payment receipt email template
 *
 * @param name - User's display name
 * @param amount - Payment amount in USD
 * @param nextBillingDate - Next billing date
 * @param invoiceUrl - Optional URL to Stripe invoice PDF
 * @param locale - Reader's language and formats (English when omitted)
 * @returns Email template with subject, HTML, and text content
 */
export function getPaymentReceiptEmailTemplate(
  name: string,
  amount: number,
  nextBillingDate: Date,
  invoiceUrl?: string,
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE
): EmailTemplate {
  return buildPaymentReceiptEmail(locale, {
    name,
    amount,
    nextBillingDate,
    invoiceUrl,
  });
}

/**
 * Generate subscription canceled email template with access end date
 *
 * This is sent when a user cancels their PRO subscription but still has
 * access until the end of their billing period.
 *
 * @param name - User's display name
 * @param plan - Subscription plan ('FREE' | 'PRO')
 * @param cancelAt - Date when access will end
 * @param locale - Reader's language and formats (English when omitted)
 * @returns Email template with subject, HTML, and text content
 */
export function getSubscriptionCanceledEmailTemplate(
  name: string,
  plan: 'FREE' | 'PRO',
  cancelAt: Date,
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE
): EmailTemplate {
  return buildSubscriptionCanceledEmail(locale, { name, plan, cancelAt });
}

/**
 * Generate the "subscription resumed" email template
 *
 * Sent when a user withdraws a scheduled cancellation: the subscription
 * continues and renews on `nextBillingDate`.
 *
 * @param name - User's display name
 * @param plan - Subscription plan ('FREE' | 'PRO')
 * @param nextBillingDate - Date the subscription renews
 * @param locale - Reader's language and formats (English when omitted)
 * @returns Email template with subject, HTML, and text content
 */
export function getSubscriptionResumedEmailTemplate(
  name: string,
  plan: 'FREE' | 'PRO',
  nextBillingDate: Date,
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE
): EmailTemplate {
  return buildSubscriptionResumedEmail(locale, { name, plan, nextBillingDate });
}

/**
 * Generate the "upgraded to yearly billing" email template
 *
 * Sent when a subscriber moves from monthly to yearly billing and the switch
 * was made (Manage Subscription S3, W5a).
 *
 * @param name - User's display name
 * @param plan - Subscription plan ('FREE' | 'PRO')
 * @param amountCharged - Charged for the switch, in USD (0 in a free trial)
 * @param yearlyPriceUsd - The yearly price, in USD
 * @param nextBillingDate - Next billing date (in a free trial, the first charge)
 * @param inTrial - True when the switch was made during the free trial
 * @param locale - Reader's language and formats (English when omitted)
 * @returns Email template with subject, HTML, and text content
 */
export function getSubscriptionUpgradedEmailTemplate(
  name: string,
  plan: 'FREE' | 'PRO',
  amountCharged: number,
  yearlyPriceUsd: number,
  nextBillingDate: Date,
  inTrial: boolean,
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE
): EmailTemplate {
  return buildSubscriptionUpgradedEmail(locale, {
    name,
    plan,
    amountCharged,
    yearlyPriceUsd,
    nextBillingDate,
    inTrial,
  });
}

/**
 * Generate the "switch to monthly billing scheduled" email template
 *
 * Sent when a yearly subscriber schedules the switch to monthly billing at
 * the renewal date (Manage Subscription S3, W5b).
 *
 * @param name - User's display name
 * @param plan - Subscription plan ('FREE' | 'PRO')
 * @param effectiveDate - The renewal date, when monthly billing starts
 * @param monthlyPriceUsd - The monthly price from then, in USD
 * @param locale - Reader's language and formats (English when omitted)
 * @returns Email template with subject, HTML, and text content
 */
export function getPlanSwitchScheduledEmailTemplate(
  name: string,
  plan: 'FREE' | 'PRO',
  effectiveDate: Date,
  monthlyPriceUsd: number,
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE
): EmailTemplate {
  return buildPlanSwitchScheduledEmail(locale, {
    name,
    plan,
    effectiveDate,
    monthlyPriceUsd,
  });
}

/**
 * Generate affiliate commission earned email template
 *
 * Sent when an affiliate code is used and commission is earned.
 *
 * @param name - Affiliate's display name
 * @param code - Affiliate code that was used
 * @param commissionAmount - Commission earned in USD
 * @param totalEarnings - Total earnings to date in USD
 * @param locale - Reader's language and formats (English when omitted)
 * @param commissionPercent - The configured commission rate. The "Commission
 *   Rate" line is left out when it is not known (the outbox event does not
 *   carry it): it used to be a fixed 20% that could disagree with the setting.
 * @returns Email template with subject, HTML, and text content
 */
export function getAffiliateCommissionEmailTemplate(
  name: string,
  code: string,
  commissionAmount: number,
  totalEarnings: number,
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE,
  commissionPercent?: number
): EmailTemplate {
  return buildAffiliateCommissionEmail(locale, {
    name,
    code,
    commissionAmount,
    totalEarnings,
    commissionPercent,
  });
}

/**
 * Send cancellation confirmation email
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @returns Email result with success status
 */
export async function sendCancellationEmail(
  email: string,
  name: string,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = getCancellationEmailTemplate(
    name,
    await localeFor(email, locale)
  );

  console.log(`[Email] Sending cancellation email to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * Send payment failed notification email
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param reason - Failure reason
 * @param price - The subscriber's own price per billing period (USD)
 * @param billingPeriod - The subscriber's billing period
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @param monthlyAtRisk - Add the warning that monthly billing may not come back
 * @returns Email result with success status
 */
export async function sendPaymentFailedEmail(
  email: string,
  name: string,
  reason: string,
  price: number,
  billingPeriod: 'monthly' | 'four_month' | 'yearly' | 'three_day' = 'monthly',
  locale?: EmailLocale,
  monthlyAtRisk = false
): Promise<EmailResult> {
  const template = getPaymentFailedEmailTemplate(
    name,
    reason,
    price,
    billingPeriod,
    await localeFor(email, locale),
    monthlyAtRisk
  );

  console.log(`[Email] Sending payment failed email to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * Send payment receipt email
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param amount - Payment amount in USD
 * @param nextBillingDate - Next billing date
 * @param invoiceUrl - Optional URL to Stripe invoice PDF
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @returns Email result with success status
 */
export async function sendPaymentReceiptEmail(
  email: string,
  name: string,
  amount: number,
  nextBillingDate: Date,
  invoiceUrl?: string,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = getPaymentReceiptEmailTemplate(
    name,
    amount,
    nextBillingDate,
    invoiceUrl,
    await localeFor(email, locale)
  );

  console.log(`[Email] Sending payment receipt to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * Send subscription canceled email with access end date
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param plan - Subscription plan ('FREE' | 'PRO')
 * @param cancelAt - Date when access will end
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @returns Email result with success status
 */
export async function sendSubscriptionCanceledEmail(
  email: string,
  name: string,
  plan: 'FREE' | 'PRO',
  cancelAt: Date,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = getSubscriptionCanceledEmailTemplate(
    name,
    plan,
    cancelAt,
    await localeFor(email, locale)
  );

  console.log(`[Email] Sending subscription canceled email to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * Send the "subscription resumed" email
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param plan - Subscription plan ('FREE' | 'PRO')
 * @param nextBillingDate - Date the subscription renews
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @returns Email result with success status
 */
export async function sendSubscriptionResumedEmail(
  email: string,
  name: string,
  plan: 'FREE' | 'PRO',
  nextBillingDate: Date,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = getSubscriptionResumedEmailTemplate(
    name,
    plan,
    nextBillingDate,
    await localeFor(email, locale)
  );

  console.log(`[Email] Sending subscription resumed email to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * Build the "reseller pass activated" email (Reseller M2b). It prints the days
 * added and the date the pass ends, never a price.
 *
 * @param name - User's display name
 * @param days - Days of PRO the code added
 * @param expiresAt - When the pass ends
 * @param locale - Reader's language and formats (English when omitted)
 */
export function getResellerCodeRedeemedEmailTemplate(
  name: string,
  days: number,
  expiresAt: Date,
  locale: EmailLocale = DEFAULT_EMAIL_LOCALE
): EmailTemplate {
  return buildResellerCodeRedeemedEmail(locale, { name, days, expiresAt });
}

/**
 * Send the "reseller pass activated" email (Reseller M2b).
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param days - Days of PRO the code added
 * @param expiresAt - When the pass ends
 * @param locale - Reader's language and formats (the recipient's own by default)
 */
export async function sendResellerCodeRedeemedEmail(
  email: string,
  name: string,
  days: number,
  expiresAt: Date,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = getResellerCodeRedeemedEmailTemplate(
    name,
    days,
    expiresAt,
    await localeFor(email, locale)
  );

  console.log('[Email] Sending reseller pass activated email');

  return sendEmail(email, template.subject, template.html);
}

// Reseller claim on redeem. None of these prints a price or a full code.

export async function sendResellerCustomerWaitingEmail(
  email: string,
  name: string,
  sequenceLabel: string,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = buildResellerCustomerWaitingEmail(
    await localeFor(email, locale),
    { name, sequenceLabel }
  );
  return sendEmail(email, template.subject, template.html);
}

export async function sendResellerClaimClosedEmail(
  email: string,
  name: string,
  codeLast4: string,
  partnerHandle: string,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = buildResellerClaimClosedEmail(
    await localeFor(email, locale),
    { name, codeLast4, partnerHandle }
  );
  return sendEmail(email, template.subject, template.html);
}

export async function sendResellerCodeReportedEmail(
  email: string,
  name: string,
  kind: string,
  handle: string | null,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = buildResellerCodeReportedEmail(
    await localeFor(email, locale),
    { name, kind, handle }
  );
  return sendEmail(email, template.subject, template.html);
}

export async function sendResellerAppealFiledEmail(
  email: string,
  name: string,
  handle: string | null,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = buildResellerAppealFiledEmail(
    await localeFor(email, locale),
    { name, handle }
  );
  return sendEmail(email, template.subject, template.html);
}

export async function sendResellerAppealDecidedEmail(
  email: string,
  name: string,
  granted: boolean,
  days: number | null,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = buildResellerAppealDecidedEmail(
    await localeFor(email, locale),
    { name, granted, days }
  );
  return sendEmail(email, template.subject, template.html);
}

export async function sendResellerAdminQueueEmail(
  email: string,
  name: string,
  pendingPayments: number,
  waitingBuyers: number,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = buildResellerAdminQueueEmail(
    await localeFor(email, locale),
    { name, pendingPayments, waitingBuyers }
  );
  return sendEmail(email, template.subject, template.html);
}

/**
 * Send the "upgraded to yearly billing" email
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param plan - Subscription plan ('FREE' | 'PRO')
 * @param amountCharged - Charged for the switch, in USD (0 in a free trial)
 * @param yearlyPriceUsd - The yearly price, in USD
 * @param nextBillingDate - Next billing date (in a free trial, the first charge)
 * @param inTrial - True when the switch was made during the free trial
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @returns Email result with success status
 */
export async function sendSubscriptionUpgradedEmail(
  email: string,
  name: string,
  plan: 'FREE' | 'PRO',
  amountCharged: number,
  yearlyPriceUsd: number,
  nextBillingDate: Date,
  inTrial: boolean,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = getSubscriptionUpgradedEmailTemplate(
    name,
    plan,
    amountCharged,
    yearlyPriceUsd,
    nextBillingDate,
    inTrial,
    await localeFor(email, locale)
  );

  console.log(`[Email] Sending subscription upgraded email to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * Send the "switch to monthly billing scheduled" email
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param plan - Subscription plan ('FREE' | 'PRO')
 * @param effectiveDate - The renewal date, when monthly billing starts
 * @param monthlyPriceUsd - The monthly price from then, in USD
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @returns Email result with success status
 */
export async function sendPlanSwitchScheduledEmail(
  email: string,
  name: string,
  plan: 'FREE' | 'PRO',
  effectiveDate: Date,
  monthlyPriceUsd: number,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = getPlanSwitchScheduledEmailTemplate(
    name,
    plan,
    effectiveDate,
    monthlyPriceUsd,
    await localeFor(email, locale)
  );

  console.log(`[Email] Sending plan switch scheduled email to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * Send affiliate commission earned email
 *
 * @param email - Recipient email address
 * @param name - Affiliate's display name
 * @param code - Affiliate code that was used
 * @param commissionAmount - Commission earned in USD
 * @param totalEarnings - Total earnings to date in USD
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @param commissionPercent - The configured commission rate, when known
 * @returns Email result with success status
 */
export async function sendAffiliateCommissionEmail(
  email: string,
  name: string,
  code: string,
  commissionAmount: number,
  totalEarnings: number,
  locale?: EmailLocale,
  commissionPercent?: number
): Promise<EmailResult> {
  const template = getAffiliateCommissionEmailTemplate(
    name,
    code,
    commissionAmount,
    totalEarnings,
    await localeFor(email, locale),
    commissionPercent
  );

  console.log(`[Email] Sending affiliate commission email to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * Day 5 and Day 7 of a no-card trial (WP-B4)
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param endsAt - When the trial ends
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @returns Email result with success status
 */
export async function sendTrialEndingReminderEmail(
  email: string,
  name: string,
  endsAt: Date,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = buildTrialEndingReminderEmail(
    await localeFor(email, locale),
    { name, endsAt }
  );

  console.log(`[Email] Sending trial-ending reminder to ${email}`);

  return sendEmail(email, template.subject, template.html);
}

/**
 * 7 and 3 days before a bank-transfer period expires (WP-B4)
 *
 * @param email - Recipient email address
 * @param name - User's display name
 * @param expiresAt - When the paid period ends
 * @param locale - Reader's language and formats (the recipient's own by default)
 * @returns Email result with success status
 */
export async function sendPrepaidExpiringReminderEmail(
  email: string,
  name: string,
  expiresAt: Date,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = buildPrepaidExpiringReminderEmail(
    await localeFor(email, locale),
    { name, expiresAt }
  );

  console.log(`[Email] Sending renewal reminder to ${email}`);

  return sendEmail(email, template.subject, template.html);
}
