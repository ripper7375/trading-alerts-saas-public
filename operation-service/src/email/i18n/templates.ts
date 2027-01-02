/**
 * The live e-mail templates, built in the reader's language and formats.
 * Pure: see `languages.ts`. The sending wrappers (`lib/email/email.ts`,
 * `operation-service/src/email/email.util.ts`) call these and hand the result
 * to Resend.
 *
 * Every value that came from a person or a provider (name, device, location,
 * reason, links) is escaped; the catalog text is static.
 */

import { escapeHtml, raw, type EmailVars } from './catalog';
import { formatEmailDate, formatEmailDateTime, formatEmailUsd } from './format';
import type { EmailLocale } from './languages';
import type { EmailMessageKey } from './messages/en-US';
import {
  APP_NAME,
  banner,
  card,
  createContext,
  displayName,
  documentShell,
  htmlToText,
  textLink,
  type EmailContext,
} from './layout';

export interface BuiltEmail {
  subject: string;
  html: string;
  text: string;
}

/** Account and security mail linked back to the app. */
const CARD_URL_FALLBACK = 'http://localhost:3000';
/** Billing mail kept its own fallback when it was written. */
const BANNER_URL_FALLBACK = 'https://davintrade.app';
export const SUPPORT_EMAIL = 'support@davintrade.app';

function appUrl(fallback: string): string {
  return process.env['NEXTAUTH_URL'] || fallback;
}

function finish(subject: string, html: string): BuiltEmail {
  return { subject, html, text: htmlToText(html) };
}

// ─── Values that arrive in English from the sender ──────────────────────────

const DEVICE_KEYS: Record<string, EmailMessageKey> = {
  desktop: 'value.device.desktop',
  mobile: 'value.device.mobile',
  tablet: 'value.device.tablet',
  unknown: 'value.unknown',
};

function deviceText(ctx: EmailContext, device: string): string {
  const key = DEVICE_KEYS[device.trim().toLowerCase()];
  return key ? ctx.p(key) : device;
}

/** `Unknown` / `Unknown location` parts become the reader's word for them. */
function placeText(ctx: EmailContext, place: string): string {
  return place
    .split(', ')
    .map((part) => {
      if (part === 'Unknown location') return ctx.p('value.unknownLocation');
      if (part === 'Unknown') return ctx.p('value.unknown');
      return part;
    })
    .join(', ');
}

// ─── Account mail ───────────────────────────────────────────────────────────

export function buildWelcomeEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(CARD_URL_FALLBACK);

  const inner = card.wrap(
    ctx,
    `${card.h1(ctx.h('welcome.heading', { name }))}
        ${card.p(ctx.h('welcome.body'))}
        ${card.h2(ctx.h('welcome.getStarted'))}
        ${card.ul(ctx, [
          ctx.h('welcome.step1'),
          ctx.h('welcome.step2'),
          ctx.h('welcome.step3'),
        ])}
        ${card.button(`${url}/free`, ctx.h('welcome.button'), '#2563eb')}
        ${card.small(ctx.h('common.questions'), '32px 0 0 0')}`
  );

  return finish(
    ctx.p('welcome.subject'),
    documentShell(ctx, ctx.p('welcome.title'), card.bodyStyle, inner)
  );
}

export function buildAffiliateWelcomeEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; codesDistributed: number }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(CARD_URL_FALLBACK);

  const inner = card.wrap(
    ctx,
    `${card.h1(ctx.h('affiliateWelcome.heading', { name }))}
        ${card.p(
          ctx.h('affiliateWelcome.body', { count: input.codesDistributed })
        )}
        ${card.button(
          `${url}/affiliate/dashboard`,
          ctx.h('affiliateWelcome.button'),
          '#2563eb'
        )}
        ${card.small(ctx.h('affiliateWelcome.footer'), '32px 0 0 0')}`
  );

  return finish(
    ctx.p('affiliateWelcome.subject'),
    documentShell(ctx, ctx.p('affiliateWelcome.title'), card.bodyStyle, inner)
  );
}

export function buildVerificationEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; verificationUrl: string }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);

  const inner = card.wrap(
    ctx,
    `${card.h1(ctx.h('verify.heading'))}
        ${card.p(ctx.h('verify.body', { name }))}
        ${card.button(
          input.verificationUrl,
          ctx.h('verify.button'),
          '#2563eb',
          ' margin: 16px 0;'
        )}
        ${card.small(ctx.h('verify.ignore'))}
        ${card.small(ctx.h('verify.expiry'), '8px 0 0 0')}`
  );

  return finish(
    ctx.p('verify.subject'),
    documentShell(ctx, ctx.p('verify.heading'), card.bodyStyle, inner)
  );
}

export function buildPasswordResetEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; resetUrl: string }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);

  const inner = card.wrap(
    ctx,
    `${card.h1(ctx.h('reset.heading'))}
        ${card.p(ctx.h('reset.body', { name }))}
        ${card.button(
          input.resetUrl,
          ctx.h('reset.button'),
          '#2563eb',
          ' margin: 16px 0;'
        )}
        ${card.small(ctx.h('reset.ignore'))}
        ${card.small(ctx.h('reset.expiry'), '8px 0 0 0')}`
  );

  return finish(
    ctx.p('reset.subject'),
    documentShell(ctx, ctx.p('reset.heading'), card.bodyStyle, inner)
  );
}

export function buildAccountDeletionEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    confirmationUrl: string;
    cancelUrl: string;
    expiresAt: Date;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);

  const inner = card.wrap(
    ctx,
    `${card.banner('#fee2e2', '#991b1b', ctx.h('accountDeletion.heading'))}
        ${card.p(ctx.h('accountDeletion.body', { name }))}
        ${card.p(ctx.h('accountDeletion.confirmIntro'))}
        ${card.button(
          input.confirmationUrl,
          ctx.h('accountDeletion.confirmButton'),
          '#dc2626',
          ' margin: 8px 0;'
        )}
        ${card.p(ctx.h('accountDeletion.cancelIntro'), '24px 0 16px 0')}
        ${card.button(
          input.cancelUrl,
          ctx.h('accountDeletion.cancelButton'),
          '#2563eb',
          ' margin: 8px 0;'
        )}
        ${card.small(
          ctx.h('accountDeletion.expiry', {
            date: formatEmailDateTime(input.expiresAt, locale),
          })
        )}`
  );

  return finish(
    ctx.p('accountDeletion.subject'),
    documentShell(ctx, ctx.p('accountDeletion.heading'), card.bodyStyle, inner)
  );
}

// ─── Security alerts ────────────────────────────────────────────────────────

export interface NewDeviceDetails {
  device: string;
  browser: string;
  os: string;
  location: string;
  ipAddress: string;
  timestamp: Date;
  /**
   * Devices this sign-in signed out (the two-device limit, WS-22). When it is not empty the
   * e-mail says so; an empty or missing list adds nothing.
   */
  signedOutDevices?: string[];
}

export function buildNewDeviceLoginEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; details: NewDeviceDetails }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const { details } = input;
  const signedOutDevices = details.signedOutDevices ?? [];
  const settingsUrl = `${appUrl(CARD_URL_FALLBACK)}/settings/security`;

  const inner = card.wrap(
    ctx,
    `${card.banner('#fef3c7', '#92400e', ctx.h('newDevice.heading'))}
        ${card.p(ctx.h('newDevice.body', { name }))}
        ${card.facts(ctx, [
          [ctx.p('label.device'), deviceText(ctx, details.device)],
          [ctx.p('label.browser'), details.browser],
          [ctx.p('label.os'), details.os],
          [ctx.p('label.location'), placeText(ctx, details.location)],
          [ctx.p('label.ipAddress'), placeText(ctx, details.ipAddress)],
          [ctx.p('label.time'), formatEmailDateTime(details.timestamp, locale)],
        ])}
        ${
          signedOutDevices.length > 0
            ? card.p(
                ctx.h('newDevice.signedOut', {
                  devices: signedOutDevices.join(', '),
                }),
                '16px 0'
              )
            : ''
        }
        ${card.p(ctx.h('newDevice.ifYou'), '16px 0')}
        ${card.p(ctx.h('newDevice.ifNotYou'), '16px 0')}
        ${card.ul(ctx, [
          ctx.h('security.changePassword'),
          ctx.h('newDevice.tip2'),
          ctx.h('newDevice.tip3'),
        ])}
        ${card.button(
          settingsUrl,
          ctx.h('security.secureButton'),
          '#dc2626',
          ` margin-${ctx.end}: 8px;`
        )}
        ${card.securityFooter(ctx, settingsUrl)}`
  );

  return finish(
    ctx.p('newDevice.subject'),
    documentShell(ctx, ctx.p('newDevice.heading'), card.bodyStyle, inner)
  );
}

export function buildPasswordChangedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    ipAddress: string;
    location: string;
    timestamp: Date;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const base = appUrl(CARD_URL_FALLBACK);

  const inner = card.wrap(
    ctx,
    `${card.banner('#dbeafe', '#1e40af', ctx.h('passwordChanged.heading'))}
        ${card.p(ctx.h('passwordChanged.body', { name }))}
        ${card.facts(ctx, [
          [ctx.p('label.time'), formatEmailDateTime(input.timestamp, locale)],
          [ctx.p('label.location'), placeText(ctx, input.location)],
          [ctx.p('label.ipAddress'), placeText(ctx, input.ipAddress)],
        ])}
        ${card.p(ctx.h('passwordChanged.ifYou'), '16px 0')}
        ${card.p(ctx.h('passwordChanged.ifNotYou'), '16px 0')}
        ${card.ul(ctx, [
          ctx.h('passwordChanged.tip1'),
          ctx.h('passwordChanged.tip2'),
          ctx.h('passwordChanged.tip3'),
        ])}
        ${card.button(
          `${base}/forgot-password`,
          ctx.h('reset.button'),
          '#dc2626'
        )}
        ${card.securityFooter(ctx, `${base}/settings/security`)}`
  );

  return finish(
    ctx.p('passwordChanged.subject'),
    documentShell(ctx, ctx.p('passwordChanged.heading'), card.bodyStyle, inner)
  );
}

export function buildTwoFactorEnabledEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    ipAddress: string;
    location: string;
    timestamp: Date;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const settingsUrl = `${appUrl(CARD_URL_FALLBACK)}/settings/security`;

  const inner = card.wrap(
    ctx,
    `${card.banner('#dcfce7', '#166534', ctx.h('twoFactorEnabled.heading'))}
        ${card.p(ctx.h('twoFactorEnabled.body', { name }))}
        ${card.facts(ctx, [
          [ctx.p('label.time'), formatEmailDateTime(input.timestamp, locale)],
          [ctx.p('label.location'), placeText(ctx, input.location)],
          [ctx.p('label.ipAddress'), placeText(ctx, input.ipAddress)],
        ])}
        ${card.h3(ctx.h('twoFactorEnabled.remindersHeading'))}
        ${card.ul(ctx, [
          ctx.h('twoFactorEnabled.reminder1'),
          ctx.h('twoFactorEnabled.reminder2'),
          ctx.h('twoFactorEnabled.reminder3'),
        ])}
        ${card.p(ctx.h('twoFactorEnabled.ifNotYou'), '16px 0')}
        ${card.button(settingsUrl, ctx.h('twoFactorEnabled.button'), '#2563eb')}
        ${card.securityFooter(ctx, settingsUrl)}`
  );

  return finish(
    ctx.p('twoFactorEnabled.subject'),
    documentShell(ctx, ctx.p('twoFactorEnabled.heading'), card.bodyStyle, inner)
  );
}

export function buildTwoFactorDisabledEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    ipAddress: string;
    location: string;
    timestamp: Date;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const settingsUrl = `${appUrl(CARD_URL_FALLBACK)}/settings/security`;

  const inner = card.wrap(
    ctx,
    `${card.banner('#fef3c7', '#92400e', ctx.h('twoFactorDisabled.heading'))}
        ${card.p(ctx.h('twoFactorDisabled.body', { name }))}
        ${card.facts(ctx, [
          [ctx.p('label.time'), formatEmailDateTime(input.timestamp, locale)],
          [ctx.p('label.location'), placeText(ctx, input.location)],
          [ctx.p('label.ipAddress'), placeText(ctx, input.ipAddress)],
        ])}
        ${card.p(
          ctx.h('twoFactorDisabled.warning'),
          '16px 0',
          ' color: #dc2626; font-weight: 500;'
        )}
        ${card.p(ctx.h('twoFactorDisabled.ifYou'), '16px 0')}
        ${card.p(ctx.h('twoFactorDisabled.ifNotYou'), '16px 0')}
        ${card.ul(ctx, [
          ctx.h('security.changePassword'),
          ctx.h('twoFactorDisabled.tip2'),
          ctx.h('twoFactorDisabled.tip3'),
        ])}
        ${card.button(settingsUrl, ctx.h('security.secureButton'), '#dc2626')}
        ${card.securityFooter(ctx, settingsUrl)}`
  );

  return finish(
    ctx.p('twoFactorDisabled.subject'),
    documentShell(
      ctx,
      ctx.p('twoFactorDisabled.heading'),
      card.bodyStyle,
      inner
    )
  );
}

/** Which kind of account the changed payout details belong to. */
export type PayoutAccountKind = 'AFFILIATE' | 'RESELLER';

/**
 * Told to the owner of an affiliate or reseller account when payout details are
 * added or changed (WS-9, CODE-06A), together with the fact that payouts to them
 * are on hold. It takes no bank detail by design: only the name and the two
 * moments. The button goes to the security settings, never to a payout page: a
 * person who did not make the change should secure the account first. A reseller
 * also gets a plain link to their dashboard, below that button.
 */
export function buildPayoutDetailsChangedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    /** When the details were added or changed. */
    changedAt: Date;
    /** When payouts to them may start. */
    holdUntil: Date;
    /** The length of the hold, in hours. */
    holdHours: number;
    /** Defaults to the affiliate wording. */
    accountKind?: PayoutAccountKind;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const settingsUrl = `${appUrl(CARD_URL_FALLBACK)}/settings/security`;
  const isReseller = input.accountKind === 'RESELLER';
  const dashboardLink = isReseller
    ? `
        ${card.p(`<a href="${escapeHtml(`${appUrl(CARD_URL_FALLBACK)}/reseller/dashboard`)}" style="color: #2563eb;">${ctx.h('payoutDetails.resellerDashboard')}</a>`, '16px 0')}`
    : '';

  const inner = card.wrap(
    ctx,
    `${card.banner('#fef3c7', '#92400e', ctx.h('payoutDetails.heading'))}
        ${card.p(ctx.h(isReseller ? 'payoutDetails.resellerBody' : 'payoutDetails.body', { name }))}
        ${card.facts(ctx, [
          [ctx.p('label.time'), formatEmailDateTime(input.changedAt, locale)],
          [
            ctx.p('payoutDetails.holdLabel'),
            formatEmailDateTime(input.holdUntil, locale),
          ],
        ])}
        ${card.p(ctx.h('payoutDetails.hold', { hours: input.holdHours }), '16px 0')}
        ${card.p(ctx.h('payoutDetails.ifYou'), '16px 0')}
        ${card.p(ctx.h('payoutDetails.ifNotYou'), '16px 0')}
        ${card.ul(ctx, [
          ctx.h('security.changePassword'),
          ctx.h('payoutDetails.tip2'),
          ctx.h('payoutDetails.tip3'),
        ])}
        ${card.button(settingsUrl, ctx.h('security.secureButton'), '#dc2626')}${dashboardLink}
        ${card.securityFooter(ctx, settingsUrl)}`
  );

  return finish(
    ctx.p('payoutDetails.subject'),
    documentShell(ctx, ctx.p('payoutDetails.heading'), card.bodyStyle, inner)
  );
}

// ─── Subscription mail ──────────────────────────────────────────────────────

/** The message that prints a price per billing period; monthly when unknown. */
function billingPriceKey(
  period: 'monthly' | 'four_month' | 'yearly' | 'three_day' | undefined
):
  | 'billing.perMonth'
  | 'billing.perFourMonths'
  | 'billing.perYear'
  | 'billing.perThreeDays' {
  if (period === 'yearly') return 'billing.perYear';
  if (period === 'four_month') return 'billing.perFourMonths';
  if (period === 'three_day') return 'billing.perThreeDays';
  return 'billing.perMonth';
}

export function buildSubscriptionConfirmationEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    plan: 'FREE' | 'PRO';
    billingPeriod: 'monthly' | 'four_month' | 'yearly' | 'three_day';
    /** PRO price per billing period, as charged. */
    priceUsd: number;
    /**
     * A payment made while the account still had days left (an earlier plan or a
     * trial): they are kept and the new period starts after them. Says how many
     * were carried over and when PRO now ends, so the customer does not fear the
     * payment or the old days were lost.
     */
    carry?: { days: number; endsAt: Date };
    /**
     * Whether to print the 7-day free trial line. Default true. A bank-transfer
     * payment is charged in full at once: it has no trial and no card.
     */
    showTrial?: boolean;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(CARD_URL_FALLBACK);
  const { plan } = input;

  const billing =
    plan === 'PRO'
      ? ctx.p(billingPriceKey(input.billingPeriod), {
          price: formatEmailUsd(input.priceUsd, locale, 0),
        })
      : formatEmailUsd(0, locale, 0);

  // The 3-day plan is charged at checkout, so it has no 7-day free trial.
  const trial =
    plan === 'PRO' &&
    input.billingPeriod !== 'three_day' &&
    input.showTrial !== false
      ? `<p style="color: #22c55e; font-weight: 600;">${ctx.h('subscription.trial')}</p>`
      : '';

  const carried = input.carry
    ? card.p(
        ctx.h('subscription.carried', {
          days: String(input.carry.days),
          date: formatEmailDateTime(input.carry.endsAt, locale),
        }),
        '16px 0'
      )
    : '';

  const proFeatures = `${card.h3(ctx.h('subscription.proHeading'))}
        ${card.ul(ctx, [
          ctx.h('subscription.pro1'),
          ctx.h('subscription.pro2'),
          ctx.h('subscription.pro3'),
          ctx.h('subscription.pro4'),
        ])}`;

  const upgradeLink = textLink(
    `${url}/pricing`,
    ctx.p('subscription.upgradeLink'),
    'color: #2563eb; font-weight: 500;'
  );
  const freeFeatures = `${card.h3(ctx.h('subscription.freeHeading'))}
        ${card.ul(ctx, [
          ctx.h('subscription.free1'),
          ctx.h('subscription.free2'),
        ])}
        ${card.p(ctx.h('subscription.upgradeLead', { link: raw(upgradeLink) }), '16px 0')}`;

  const inner = card.wrap(
    ctx,
    `${card.h1(ctx.h('subscription.heading'))}
        ${card.p(ctx.h('subscription.body', { name, plan }))}

        <div style="background: #f4f4f5; border-radius: 8px; padding: 20px; margin: 20px 0;">
          <h3 style="color: #18181b; margin: 0 0 12px 0; font-size: 16px;">${ctx.h('subscription.planDetails')}</h3>
          <p style="color: #52525b; margin: 4px 0;"><strong>${ctx.h('subscription.tier')}</strong> ${plan}</p>
          <p style="color: #52525b; margin: 4px 0;"><strong>${ctx.h('subscription.billing')}</strong> ${billing}</p>
          ${trial}
        </div>

        ${carried}

        ${plan === 'PRO' ? proFeatures : freeFeatures}

        ${card.button(`${url}${plan === 'PRO' ? '/terminal' : '/free'}`, ctx.h('welcome.button'), '#2563eb')}
        ${card.small(ctx.h('common.questions'), '32px 0 0 0')}`
  );

  return finish(
    ctx.p('subscription.subject', { plan }),
    documentShell(ctx, ctx.p('subscription.heading'), card.bodyStyle, inner)
  );
}

export function buildCancellationEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);

  const inner = `${banner.header('#f3f4f6', '#374151', ctx.h('cancellation.heading'))}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('cancellation.body', { app: APP_NAME }))}

    ${banner.p(ctx.h('cancellation.freeAccess'))}

    ${banner.ul(ctx, [
      ctx.h('freeTier.xauusd'),
      ctx.h('freeTier.marketData'),
      ctx.h('freeTier.noAlerts'),
    ])}

    ${banner.callout(
      ctx,
      '#22c55e',
      `<p style="margin: 0; font-size: 14px;">
        <strong>${ctx.h('cancellation.changedMind')}</strong><br>
        ${ctx.h('cancellation.upgradeAgain')}
      </p>`
    )}

    ${banner.button(`${url}/pricing`, ctx.h('cancellation.button'), '#22c55e')}

    ${banner.p(ctx.h('cancellation.thanks'))}

    ${banner.signature(ctx, url)}`)}`;

  return finish(
    ctx.p('cancellation.subject'),
    documentShell(ctx, ctx.p('cancellation.heading'), banner.bodyStyle, inner)
  );
}

export function buildPaymentFailedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    reason: string;
    /** The subscriber's own price per billing period, in USD. */
    price: number;
    billingPeriod?: 'monthly' | 'four_month' | 'yearly' | 'three_day';
    /** A monthly Stripe plan while monthly is not on public sale. */
    monthlyAtRisk?: boolean;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const amount = ctx.p(billingPriceKey(input.billingPeriod), {
    price: formatEmailUsd(input.price, locale, 0),
  });
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );

  const inner = `${banner.header('#fef2f2', '#dc2626', ctx.h('paymentFailed.heading'))}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('paymentFailed.body', { app: APP_NAME, amount }))}

    ${banner.callout(
      ctx,
      '#dc2626',
      `<p style="margin: 0; font-size: 14px; color: #991b1b;">
        ${ctx.h('paymentFailed.reason', { reason: input.reason })}
      </p>`,
      '#fef2f2'
    )}

    ${banner.p(ctx.h('paymentFailed.action'))}

    ${input.monthlyAtRisk ? banner.p(ctx.h('paymentFailed.monthlyAtRisk')) : ''}

    ${banner.button(
      `${url}/settings/billing`,
      ctx.h('paymentFailed.button'),
      '#dc2626'
    )}

    ${banner.p(ctx.h('paymentFailed.downgrade'))}

    <p style="font-size: 14px; color: #666;">
      ${ctx.h('common.needHelpReply', { email: raw(support) })}
    </p>

    ${banner.signature(ctx, url)}`)}`;

  return finish(
    ctx.p('paymentFailed.subject'),
    documentShell(ctx, ctx.p('paymentFailed.heading'), banner.bodyStyle, inner)
  );
}

export function buildPaymentReceiptEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    /** Amount paid, in USD. */
    amount: number;
    nextBillingDate: Date;
    invoiceUrl?: string;
    /** When the payment was taken; now by default. */
    paidAt?: Date;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);

  const invoice = input.invoiceUrl
    ? banner.button(input.invoiceUrl, ctx.h('receipt.button'), '#2563eb')
    : '';

  const inner = `${banner.header(
    'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
    'white',
    ctx.h('receipt.heading')
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('receipt.body'))}

    ${banner.statement(ctx, [
      {
        label: ctx.p('receipt.description'),
        text: ctx.p('receipt.descriptionValue', { app: APP_NAME }),
        bold: true,
      },
      {
        label: ctx.p('receipt.amount'),
        text: formatEmailUsd(input.amount, locale),
        bold: true,
      },
      {
        label: ctx.p('receipt.date'),
        text: formatEmailDate(input.paidAt ?? new Date(), locale),
      },
      {
        label: ctx.p('receipt.nextBilling'),
        text: formatEmailDate(input.nextBillingDate, locale),
      },
    ])}

    ${invoice}

    ${banner.p(ctx.h('receipt.thanks'))}

    ${banner.signature(ctx, url)}`)}`;

  return finish(
    ctx.p('receipt.subject', { app: APP_NAME }),
    documentShell(ctx, ctx.p('receipt.title'), banner.bodyStyle, inner)
  );
}

export function buildSubscriptionCanceledEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    plan: 'FREE' | 'PRO';
    cancelAt: Date;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const { plan } = input;
  const date = formatEmailDate(input.cancelAt, locale);
  const reactivate = textLink(
    `${url}/settings/billing`,
    ctx.p('canceled.reactivateLink'),
    'color: #0066cc; font-weight: 600;'
  );
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );

  const inner = `${banner.header('#cc0000', 'white', ctx.h('canceled.heading'))}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('canceled.body', { plan }))}

    ${banner.callout(
      ctx,
      '#ffc107',
      `<p style="margin: 0; font-size: 14px;">
        ${ctx.h('canceled.accessUntil', { date })}<br>
        ${ctx.h('canceled.accessNote', { plan, date })}
      </p>`,
      '#fff3cd'
    )}

    ${banner.p(ctx.h('canceled.afterwards'))}

    ${banner.ul(
      ctx,
      [
        ctx.h('freeTier.xauusd'),
        ctx.h('freeTier.marketData'),
        ctx.h('freeTier.noAlerts'),
      ],
      8
    )}

    ${banner.p(ctx.h('canceled.reactivate', { link: raw(reactivate) }))}

    ${banner.signature(
      ctx,
      url,
      `${ctx.h('common.needHelpContact', { email: raw(support) })}<br><br>`
    )}`)}`;

  return finish(
    ctx.p('canceled.subject'),
    documentShell(ctx, ctx.p('canceled.heading'), banner.bodyStyle, inner)
  );
}

/**
 * Sent when a subscriber withdraws a scheduled cancellation (Manage
 * Subscription S2, workflow W4): the subscription continues and renews on
 * `nextBillingDate`.
 */
export function buildSubscriptionResumedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    plan: 'FREE' | 'PRO';
    nextBillingDate: Date;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const { plan } = input;
  const date = formatEmailDate(input.nextBillingDate, locale);
  const manage = textLink(
    `${url}/settings/billing`,
    ctx.p('resumed.manageLink'),
    'color: #0066cc; font-weight: 600;'
  );
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );

  const inner = `${banner.header(
    'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
    'white',
    ctx.h('resumed.heading')
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('resumed.body', { plan }))}

    ${banner.callout(
      ctx,
      '#22c55e',
      `<p style="margin: 0; font-size: 14px;">
        ${ctx.h('resumed.nextBilling', { date })}<br>
        ${ctx.h('resumed.note', { plan, date })}
      </p>`,
      '#f0fdf4'
    )}

    ${banner.p(ctx.h('resumed.manage', { link: raw(manage) }))}

    ${banner.signature(
      ctx,
      url,
      `${ctx.h('common.needHelpContact', { email: raw(support) })}<br><br>`
    )}`)}`;

  return finish(
    ctx.p('resumed.subject', { plan }),
    documentShell(ctx, ctx.p('resumed.heading'), banner.bodyStyle, inner)
  );
}

/**
 * Sent when a customer redeems a reseller pass code (Reseller M2b,
 * `RESELLER_CODE_REDEEMED`). Prints the days added and the date the pass ends,
 * and NOTHING about money: no price, no wholesale figure, no reseller, no code.
 */
export function buildResellerCodeRedeemedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    /** Days of PRO this code added. */
    days: number;
    /** When the pass (stacked with any earlier one) ends. */
    expiresAt: Date;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const days = String(input.days);
  const expiresAt = formatEmailDate(input.expiresAt, locale);
  const manage = textLink(
    `${url}/settings/billing`,
    ctx.p('resellerRedeemed.manageLink'),
    'color: #0066cc; font-weight: 600;'
  );
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );

  const inner = `${banner.header(
    'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
    'white',
    ctx.h('resellerRedeemed.heading')
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('resellerRedeemed.body', { days }))}

    ${banner.callout(
      ctx,
      '#22c55e',
      `<p style="margin: 0; font-size: 14px;">
        ${ctx.h('resellerRedeemed.expires', { expiresAt })}
      </p>`,
      '#f0fdf4'
    )}

    ${banner.p(manage)}

    ${banner.signature(
      ctx,
      url,
      `${ctx.h('common.needHelpContact', { email: raw(support) })}<br><br>`
    )}`)}`;

  return finish(
    ctx.p('resellerRedeemed.subject'),
    documentShell(
      ctx,
      ctx.p('resellerRedeemed.heading'),
      banner.bodyStyle,
      inner
    )
  );
}

// ─── Reseller claim on redeem ───────────────────────────────────────────────

type MessageRef = [
  key: EmailMessageKey,
  vars?: Record<string, string | number>,
];

/**
 * The claim-on-redeem notices: a header, one paragraph and links. None of them
 * prints a price, an amount or a full code.
 */
function resellerNotice(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    subject: MessageRef;
    heading: EmailMessageKey;
    body: MessageRef;
    /** `[path on the app, link text]`. */
    links: Array<[string, EmailMessageKey]>;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );
  const links = input.links
    .map(([path, key]) =>
      banner.p(
        textLink(
          `${url}${path}`,
          ctx.p(key),
          'color: #0066cc; font-weight: 600;'
        )
      )
    )
    .join('\n\n    ');

  const inner = `${banner.header(
    'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
    'white',
    ctx.h(input.heading)
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h(input.body[0], input.body[1]))}

    ${links}

    ${banner.signature(
      ctx,
      url,
      `${ctx.h('common.needHelpContact', { email: raw(support) })}<br><br>`
    )}`)}`;

  return finish(
    ctx.p(input.subject[0], input.subject[1]),
    documentShell(ctx, ctx.p(input.heading), banner.bodyStyle, inner)
  );
}

/** `RESELLER_CUSTOMER_WAITING`: to the reseller whose unpaid code a buyer registered. */
export function buildResellerCustomerWaitingEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; sequenceLabel: string }
): BuiltEmail {
  const vars = { sequenceLabel: input.sequenceLabel };
  return resellerNotice(locale, {
    name: input.name,
    subject: ['resellerWaiting.subject', vars],
    heading: 'resellerWaiting.heading',
    body: ['resellerWaiting.body', vars],
    links: [['/reseller/dashboard', 'payoutDetails.resellerDashboard']],
  });
}

/** `RESELLER_CLAIM_CLOSED`: to the buyer whose registered code was cancelled or expired. */
export function buildResellerClaimClosedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    codeLast4: string;
    partnerHandle: string;
  }
): BuiltEmail {
  return resellerNotice(locale, {
    name: input.name,
    subject: ['claimClosed.subject'],
    heading: 'claimClosed.heading',
    body: [
      'claimClosed.body',
      { codeLast4: input.codeLast4, partnerHandle: input.partnerHandle },
    ],
    links: [
      ['/redeem', 'claimClosed.redeem'],
      [
        `/reseller/directory?q=${encodeURIComponent(input.partnerHandle)}`,
        'claimClosed.directory',
      ],
    ],
  });
}

/** `RESELLER_CODE_REPORTED`: to the admins, for a buyer's report on a code. */
export function buildResellerCodeReportedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    kind: string;
    /** The reseller name on the code, when one could be read. */
    handle: string | null;
  }
): BuiltEmail {
  return resellerNotice(locale, {
    name: input.name,
    subject: ['codeReported.subject'],
    heading: 'codeReported.heading',
    body: [
      'codeReported.body',
      { kind: input.kind, handle: input.handle ?? '-' },
    ],
    links: [['/admin/resellers/code-reports', 'codeReported.open']],
  });
}

/** `RESELLER_APPEAL_FILED`: to the admins, when a buyer appeals a problem case. */
export function buildResellerAppealFiledEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    /** The reseller name on the code, when one could be read. */
    handle: string | null;
  }
): BuiltEmail {
  return resellerNotice(locale, {
    name: input.name,
    subject: ['codeAppealFiled.subject'],
    heading: 'codeAppealFiled.heading',
    body: ['codeAppealFiled.body', { handle: input.handle ?? '-' }],
    links: [['/admin/resellers/problem-cases', 'codeAppealFiled.open']],
  });
}

/** `RESELLER_APPEAL_DECIDED`: to the buyer. It prints no code and no price. */
export function buildResellerAppealDecidedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    granted: boolean;
    /** PRO days of the DavinTrade code; null when rejected. */
    days: number | null;
  }
): BuiltEmail {
  return resellerNotice(locale, {
    name: input.name,
    subject: [
      input.granted
        ? 'codeAppealGranted.subject'
        : 'codeAppealRejected.subject',
    ],
    heading: input.granted
      ? 'codeAppealGranted.heading'
      : 'codeAppealRejected.heading',
    body: input.granted
      ? ['codeAppealGranted.body', { days: String(input.days ?? '') }]
      : ['codeAppealRejected.body'],
    links: [['/redeem', 'codeAppeal.redeem']],
  });
}

/** `RESELLER_ADMIN_QUEUE`: the admins' daily count before the activation batch. */
export function buildResellerAdminQueueEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    pendingPayments: number;
    waitingBuyers: number;
  }
): BuiltEmail {
  return resellerNotice(locale, {
    name: input.name,
    subject: ['adminQueue.subject'],
    heading: 'adminQueue.heading',
    body: [
      'adminQueue.body',
      {
        pendingPayments: input.pendingPayments,
        waitingBuyers: input.waitingBuyers,
      },
    ],
    links: [['/admin/resellers/reports', 'adminQueue.open']],
  });
}

/**
 * Sent when a subscriber moves from monthly to yearly billing and the switch has
 * been made (Manage Subscription S3, workflow W5a). `amountCharged` is what the
 * prorated invoice took today (the yearly price minus the credit for the unused
 * monthly time); it is 0 during a free trial, where the price changes now and
 * the first charge is the yearly price on `nextBillingDate`.
 */
export function buildSubscriptionUpgradedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    plan: 'FREE' | 'PRO';
    /** Charged for the switch, in USD. */
    amountCharged: number;
    /** The yearly price, in USD. */
    yearlyPriceUsd: number;
    /** The next billing date; in a free trial, the date of the first charge. */
    nextBillingDate: Date;
    inTrial: boolean;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const { plan } = input;
  const amount = formatEmailUsd(input.amountCharged, locale);
  const price = formatEmailUsd(input.yearlyPriceUsd, locale);
  const date = formatEmailDate(input.nextBillingDate, locale);
  const manage = textLink(
    `${url}/settings/billing`,
    ctx.p('planChange.manageLink'),
    'color: #0066cc; font-weight: 600;'
  );
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );

  const inner = `${banner.header(
    'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
    'white',
    ctx.h('upgraded.heading')
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('upgraded.body', { plan }))}

    ${banner.callout(
      ctx,
      '#22c55e',
      `<p style="margin: 0; font-size: 14px;">
        ${ctx.h('upgraded.charged', { amount })}<br>
        ${ctx.h('upgraded.price', { price })}<br>
        ${ctx.h(input.inTrial ? 'upgraded.firstCharge' : 'upgraded.nextBilling', { date })}<br>
        ${ctx.h(input.inTrial ? 'upgraded.trialNote' : 'upgraded.note', { date })}
      </p>`,
      '#f0fdf4'
    )}

    ${banner.p(ctx.h('planChange.manage', { link: raw(manage) }))}

    ${banner.signature(
      ctx,
      url,
      `${ctx.h('common.needHelpContact', { email: raw(support) })}<br><br>`
    )}`)}`;

  return finish(
    ctx.p('upgraded.subject'),
    documentShell(ctx, ctx.p('upgraded.heading'), banner.bodyStyle, inner)
  );
}

/**
 * Sent when a yearly subscriber schedules the switch to monthly billing
 * (Manage Subscription S3, workflow W5b). Nothing is charged or refunded now:
 * yearly access continues until `effectiveDate`, when the monthly price applies.
 */
export function buildPlanSwitchScheduledEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    plan: 'FREE' | 'PRO';
    /** The renewal date, when monthly billing starts. */
    effectiveDate: Date;
    /** The monthly price that applies from then, in USD. */
    monthlyPriceUsd: number;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const { plan } = input;
  const date = formatEmailDate(input.effectiveDate, locale);
  const price = formatEmailUsd(input.monthlyPriceUsd, locale);
  const manage = textLink(
    `${url}/settings/billing`,
    ctx.p('planChange.manageLink'),
    'color: #0066cc; font-weight: 600;'
  );
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );

  const inner = `${banner.header(
    'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)',
    'white',
    ctx.h('switchScheduled.heading')
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('switchScheduled.body', { plan, date }))}

    ${banner.callout(
      ctx,
      '#3b82f6',
      `<p style="margin: 0; font-size: 14px;">
        ${ctx.h('switchScheduled.date', { date })}<br>
        ${ctx.h('switchScheduled.price', { price })}<br>
        ${ctx.h('switchScheduled.note', { date })}
      </p>`,
      '#eff6ff'
    )}

    ${banner.p(ctx.h('switchScheduled.keep', { link: raw(manage) }))}

    ${banner.signature(
      ctx,
      url,
      `${ctx.h('common.needHelpContact', { email: raw(support) })}<br><br>`
    )}`)}`;

  return finish(
    ctx.p('switchScheduled.subject'),
    documentShell(
      ctx,
      ctx.p('switchScheduled.heading'),
      banner.bodyStyle,
      inner
    )
  );
}

export function buildAffiliateCommissionEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    code: string;
    /** Commission earned, in USD. */
    commissionAmount: number;
    /** Total earned to date, in USD. */
    totalEarnings: number;
    /** The configured commission rate; the line is left out when unknown. */
    commissionPercent?: number;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const earned = formatEmailUsd(input.commissionAmount, locale);

  const rate =
    input.commissionPercent === undefined
      ? ''
      : `<p style="font-size: 14px; color: #666;">
      ${ctx.h('commission.rate', { percent: input.commissionPercent })}
    </p>`;

  const inner = `${banner.header(
    'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
    'white',
    ctx.h('commission.heading')
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('commission.body'))}

    ${banner.statement(ctx, [
      { label: ctx.p('commission.codeUsed'), text: input.code, bold: true },
      {
        label: ctx.p('commission.earned'),
        text: `+${earned}`,
        bold: true,
        color: '#22c55e',
      },
      {
        label: ctx.p('commission.total'),
        text: formatEmailUsd(input.totalEarnings, locale),
        bold: true,
      },
    ])}

    ${rate}

    ${banner.button(
      `${url}/affiliate/dashboard`,
      ctx.h('commission.button'),
      '#22c55e'
    )}

    ${banner.signature(ctx, url)}`)}`;

  return finish(
    ctx.p('commission.subject', { amount: earned, app: APP_NAME }),
    documentShell(ctx, ctx.p('commission.heading'), banner.bodyStyle, inner)
  );
}

// ─── Payment reminders (WP-B4) ──────────────────────────────────────────────

/** Where a reminder sends the reader: the live amount and the payee notice. */
const TRANSFER_PAGE_PATH = '/checkout/transfer';

function reminderEmail(
  ctx: EmailContext,
  name: string | null | undefined,
  kind: 'trialEnding' | 'renewal',
  date: string
): BuiltEmail {
  const url = appUrl(BANNER_URL_FALLBACK);
  const subject = ctx.p(`${kind}.subject`, { date });
  const bonus =
    kind === 'trialEnding'
      ? banner.callout(
          ctx,
          '#22c55e',
          `<p style="margin: 0; font-size: 14px;">${ctx.h('trialEnding.bonus')}</p>`,
          '#f0fdf4'
        )
      : '';

  const inner = `${banner.header(
    'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
    'white',
    ctx.h(`${kind}.heading`)
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name: displayName(ctx, name) }))}

    ${banner.p(ctx.h(`${kind}.body`, { date }))}

    ${banner.p(ctx.h(`${kind}.pay`))}

    ${bonus}

    ${banner.button(
      `${url}${TRANSFER_PAGE_PATH}`,
      ctx.h('reminder.payLink'),
      '#d97706'
    )}

    ${banner.p(ctx.h('reminder.otherwise'))}

    ${banner.signature(ctx, url)}`)}`;

  return finish(
    subject,
    documentShell(ctx, ctx.p(`${kind}.heading`), banner.bodyStyle, inner)
  );
}

/** Day 5 and Day 7 of a no-card trial. */
export function buildTrialEndingReminderEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; endsAt: Date }
): BuiltEmail {
  return reminderEmail(
    createContext(locale),
    input.name,
    'trialEnding',
    formatEmailDateTime(input.endsAt, locale)
  );
}

/** 7 and 3 days before a bank-transfer period expires. */
export function buildPrepaidExpiringReminderEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; expiresAt: Date }
): BuiltEmail {
  return reminderEmail(
    createContext(locale),
    input.name,
    'renewal',
    formatEmailDate(input.expiresAt, locale)
  );
}

/** The same reminder as an in-app notification, in the reader's language. */
export function buildReminderNotice(
  locale: EmailLocale,
  kind: 'trial' | 'renewal',
  endsAt: Date
): { title: string; body: string; link: string } {
  const ctx = createContext(locale);
  const prefix = kind === 'trial' ? 'trialEnding' : 'renewal';
  const date =
    kind === 'trial'
      ? formatEmailDateTime(endsAt, locale)
      : formatEmailDate(endsAt, locale);
  return {
    title: ctx.p(`${prefix}.heading`),
    body: ctx.p(`${prefix}.notice`, { date }),
    link: TRANSFER_PAGE_PATH,
  };
}

// ─── Free sample trial (M3) ─────────────────────────────────────────────────
//
// A sample is a no-card trial that began with a code. Its mail shows no price
// and no code, has no bank-transfer text and no bonus month, and never says the
// free days move onto a card plan: close to the end a card is charged at once.

/** Where a PRO pass is redeemed, and where the plans are. */
const REDEEM_PAGE_PATH = '/redeem';
const PLANS_PAGE_PATH = '/pricing';

/** How to keep PRO (a pass, or a plan) and what happens otherwise. */
function sampleNextSteps(ctx: EmailContext, url: string): string {
  const plans = textLink(
    `${url}${PLANS_PAGE_PATH}`,
    ctx.p('sample.plansLink'),
    'color: #0066cc; font-weight: 600;'
  );
  return `${banner.p(ctx.h('sample.continue'))}

    ${banner.button(
      `${url}${REDEEM_PAGE_PATH}`,
      ctx.h('sample.redeemLink'),
      '#2563eb'
    )}

    ${banner.p(plans)}

    ${banner.p(ctx.h('reminder.otherwise'))}`;
}

/** Sent when a free sample code is redeemed. */
export function buildSampleTrialStartedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    /** When the sample ends. */
    expiresAt: Date;
    /** Free days the code gave. */
    days: number;
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const days = String(input.days);
  const date = formatEmailDateTime(input.expiresAt, locale);

  const inner = `${banner.header(
    'linear-gradient(135deg, #22c55e 0%, #16a34a 100%)',
    'white',
    ctx.h('sampleStarted.heading')
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('sampleStarted.body', { days }))}

    ${banner.callout(
      ctx,
      '#22c55e',
      `<p style="margin: 0; font-size: 14px;">${ctx.h('sampleStarted.expires', { date })}</p>`,
      '#f0fdf4'
    )}

    ${banner.p(`<strong>${ctx.h('subscription.proHeading')}</strong>`)}
    ${banner.ul(ctx, [
      ctx.h('subscription.pro1'),
      ctx.h('subscription.pro2'),
      ctx.h('subscription.pro3'),
      ctx.h('subscription.pro4'),
    ])}

    ${sampleNextSteps(ctx, url)}

    ${banner.signature(ctx, url)}`)}`;

  return finish(
    ctx.p('sampleStarted.subject'),
    documentShell(ctx, ctx.p('sampleStarted.heading'), banner.bodyStyle, inner)
  );
}

/** 72 and 24 hours before a free sample ends. */
export function buildSampleTrialEndingReminderEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; endsAt: Date }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK);
  const date = formatEmailDateTime(input.endsAt, locale);

  const inner = `${banner.header(
    'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
    'white',
    ctx.h('sampleEnding.heading')
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name }))}

    ${banner.p(ctx.h('sampleEnding.body', { date }))}

    ${sampleNextSteps(ctx, url)}

    ${banner.signature(ctx, url)}`)}`;

  return finish(
    ctx.p('sampleEnding.subject', { date }),
    documentShell(ctx, ctx.p('sampleEnding.heading'), banner.bodyStyle, inner)
  );
}

/** The sample reminder as an in-app notification: it opens the redeem page. */
export function buildSampleTrialEndingNotice(
  locale: EmailLocale,
  endsAt: Date
): { title: string; body: string; link: string } {
  const ctx = createContext(locale);
  return {
    title: ctx.p('sampleEnding.heading'),
    body: ctx.p('sampleEnding.notice', {
      date: formatEmailDateTime(endsAt, locale),
    }),
    link: REDEEM_PAGE_PATH,
  };
}

// ─── Account suspension (UB-4d) ─────────────────────────────────────────────

/**
 * The five e-mails a person gets about their suspension (order UB-4, section 5.4). Beyond the
 * neutral sentence none says why, none carries a note or a token: signing in is the proof, so the
 * way back is the plain sign-in page.
 */
function caseEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    subject: EmailMessageKey;
    heading: EmailMessageKey;
    /** The paragraphs below the greeting, already-safe HTML. */
    body: (
      ctx: EmailContext,
      parts: { signIn: string; support: ReturnType<typeof raw> }
    ) => string[];
  }
): BuiltEmail {
  const ctx = createContext(locale);
  const name = displayName(ctx, input.name);
  const url = appUrl(BANNER_URL_FALLBACK).replace(/\/+$/, '');
  const paragraphs = input.body(ctx, {
    signIn: card.button(`${url}/login`, ctx.h('caseMail.signIn'), '#2563eb'),
    support: raw(
      textLink(`mailto:${SUPPORT_EMAIL}`, SUPPORT_EMAIL, 'color: #2563eb;')
    ),
  });

  const inner = card.wrap(
    ctx,
    `${card.h1(ctx.h(input.heading))}
        ${card.p(ctx.h('common.greeting', { name }))}
        ${paragraphs.join('\n        ')}`
  );

  return finish(
    ctx.p(input.subject),
    documentShell(ctx, ctx.p(input.heading), card.bodyStyle, inner)
  );
}

interface CaseEmailInput {
  name: string | null | undefined;
  /** `BC-XXXXXX`, the reference the person can quote. */
  caseRef: string;
}

/** `USER_BANNED`: the account is suspended; signing in opens the appeal. */
export function buildAccountSuspendedEmail(
  locale: EmailLocale,
  input: CaseEmailInput
): BuiltEmail {
  return caseEmail(locale, {
    name: input.name,
    subject: 'suspension.subject',
    heading: 'suspension.heading',
    body: (ctx, { signIn }) => [
      card.p(ctx.h('suspension.body')),
      card.p(ctx.h('suspension.review')),
      signIn,
      card.small(ctx.h('caseMail.reference', { ref: input.caseRef })),
    ],
  });
}

/** `USER_APPEAL_SUBMITTED`: the appeal arrived and a person will read it. */
export function buildAppealReceivedEmail(
  locale: EmailLocale,
  input: CaseEmailInput
): BuiltEmail {
  return caseEmail(locale, {
    name: input.name,
    subject: 'appealReceived.subject',
    heading: 'appealReceived.heading',
    body: (ctx) => [
      card.p(ctx.h('appealReceived.body')),
      card.small(ctx.h('caseMail.reference', { ref: input.caseRef })),
    ],
  });
}

/** `USER_APPEAL_KEPT`: the appeal was read and the suspension stays. */
export function buildAppealKeptEmail(
  locale: EmailLocale,
  input: CaseEmailInput
): BuiltEmail {
  return caseEmail(locale, {
    name: input.name,
    subject: 'appealKept.subject',
    heading: 'appealKept.heading',
    body: (ctx, { support }) => [
      card.p(
        ctx.h('appealKept.body', { email: support, ref: input.caseRef }),
        '0'
      ),
    ],
  });
}

/** `USER_UNBANNED`: access is back. */
export function buildAccountRestoredEmail(
  locale: EmailLocale,
  input: CaseEmailInput
): BuiltEmail {
  return caseEmail(locale, {
    name: input.name,
    subject: 'accessRestored.subject',
    heading: 'accessRestored.heading',
    body: (ctx, { signIn }) => [
      card.p(ctx.h('accessRestored.body')),
      signIn,
      card.small(ctx.h('caseMail.reference', { ref: input.caseRef })),
    ],
  });
}

/** `USER_CLOSURE_NOTICE`: the account is closed for good (the 24-hour undo window is over). */
export function buildAccountClosedEmail(
  locale: EmailLocale,
  input: CaseEmailInput
): BuiltEmail {
  return caseEmail(locale, {
    name: input.name,
    subject: 'accountClosed.subject',
    heading: 'accountClosed.heading',
    body: (ctx, { support }) => [
      card.p(
        ctx.h('accountClosed.body', { email: support, ref: input.caseRef }),
        '0'
      ),
    ],
  });
}

// ─── Remittance Agent (M2b) ─────────────────────────────────────────────────
//
// A header, short paragraphs and one link. The only money printed is the retail
// price of the pass: never the Remittance Fee rate or an agent's settlement debit.

const BILLING_PAGE_PATH = '/settings/billing';
const LOCAL_PAY_PAGE_PATH = '/pay/local';
const AGENT_PAGE_PATH = '/remittance/agent';
const REMITTANCE_ADMIN_PATH = '/admin/remittance';

type RemittanceLine = [key: EmailMessageKey, vars?: EmailVars];

function remittanceEmail(
  ctx: EmailContext,
  input: {
    name: string | null | undefined;
    subject: RemittanceLine;
    heading: EmailMessageKey;
    lines: RemittanceLine[];
    /** `[path on the app, link text]`. */
    link?: [string, EmailMessageKey];
  }
): BuiltEmail {
  const url = appUrl(BANNER_URL_FALLBACK).replace(/\/+$/, '');
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );
  const paragraphs = input.lines
    .map(([key, vars]) => banner.p(ctx.h(key, vars)))
    .join('\n\n    ');
  const link = input.link
    ? banner.button(`${url}${input.link[0]}`, ctx.h(input.link[1]), '#2563eb')
    : '';

  const inner = `${banner.header(
    'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
    'white',
    ctx.h(input.heading)
  )}

  ${banner.content(`${banner.p(ctx.h('common.greeting', { name: displayName(ctx, input.name) }))}

    ${paragraphs}

    ${link}

    ${banner.signature(
      ctx,
      url,
      `${ctx.h('common.needHelpContact', { email: raw(support) })}<br><br>`
    )}`)}`;

  return finish(
    ctx.p(input.subject[0], input.subject[1]),
    documentShell(ctx, ctx.p(input.heading), banner.bodyStyle, inner)
  );
}

/** `REMITTANCE_ORDER_CONFIRMED`: to the buyer. */
export function buildRemittanceOrderConfirmedEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    reference: string;
    priceUsd: number;
    durationDays: number;
    expiresAt: Date;
  }
): BuiltEmail {
  const days = String(input.durationDays);
  return remittanceEmail(createContext(locale), {
    name: input.name,
    subject: ['remitConfirmed.subject', { days }],
    heading: 'remitConfirmed.heading',
    lines: [
      ['remitConfirmed.body', { reference: input.reference, days }],
      [
        'remitConfirmed.price',
        { price: formatEmailUsd(input.priceUsd, locale) },
      ],
      [
        'remitConfirmed.expires',
        { date: formatEmailDate(input.expiresAt, locale) },
      ],
    ],
    link: [BILLING_PAGE_PATH, 'resellerRedeemed.manageLink'],
  });
}

/** `REMITTANCE_RENEWAL_REMINDER`: to the buyer, before the pass ends. */
export function buildRemittanceRenewalReminderEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    priceUsd: number;
    durationDays: number;
    expiresAt: Date;
  }
): BuiltEmail {
  const date = formatEmailDate(input.expiresAt, locale);
  return remittanceEmail(createContext(locale), {
    name: input.name,
    subject: ['remitRenewal.subject', { date }],
    heading: 'remitRenewal.heading',
    lines: [
      ['remitRenewal.body', { date }],
      [
        'remitRenewal.price',
        {
          days: String(input.durationDays),
          price: formatEmailUsd(input.priceUsd, locale),
        },
      ],
    ],
    link: [LOCAL_PAY_PAGE_PATH, 'remitRenewal.button'],
  });
}

/** `REMITTANCE_PROVISIONAL_NOTICE`: to the buyer, while the payment is still being checked. */
export function buildRemittanceProvisionalNoticeEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    reference: string;
    provisionalUntil: Date;
  }
): BuiltEmail {
  return remittanceEmail(createContext(locale), {
    name: input.name,
    subject: ['remitProvisional.subject'],
    heading: 'remitProvisional.heading',
    lines: [
      ['remitProvisional.body', { reference: input.reference }],
      [
        'remitProvisional.limits',
        { date: formatEmailDateTime(input.provisionalUntil, locale) },
      ],
      ['remitProvisional.noRepay'],
    ],
    link: [BILLING_PAGE_PATH, 'resellerRedeemed.manageLink'],
  });
}

/** `REMITTANCE_ACCESS_REVOKED`: to the buyer. It gives no reason beyond the neutral sentence. */
export function buildRemittanceAccessRevokedEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; reference: string }
): BuiltEmail {
  const support = textLink(
    `mailto:${SUPPORT_EMAIL}`,
    SUPPORT_EMAIL,
    'color: #2563eb;'
  );
  return remittanceEmail(createContext(locale), {
    name: input.name,
    subject: ['remitRevoked.subject'],
    heading: 'remitRevoked.heading',
    lines: [
      ['remitRevoked.body', { reference: input.reference }],
      [
        'remitRevoked.contact',
        { email: raw(support), reference: input.reference },
      ],
    ],
  });
}

/** `REMITTANCE_AGENT_NEW_PROOF`: to the assigned agent. */
export function buildRemittanceAgentNewProofEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    reference: string;
    slaDeadlineAt: Date;
  }
): BuiltEmail {
  return remittanceEmail(createContext(locale), {
    name: input.name,
    subject: ['remitNewProof.subject', { reference: input.reference }],
    heading: 'remitNewProof.heading',
    lines: [
      ['remitNewProof.body', { reference: input.reference }],
      [
        'remitNewProof.action',
        { deadline: formatEmailDateTime(input.slaDeadlineAt, locale) },
      ],
      ['remitNewProof.queue'],
    ],
    link: [AGENT_PAGE_PATH, 'remitAgent.open'],
  });
}

/**
 * `REMITTANCE_AGENT_SLA_WARNING`: a reminder, or (`final`) the last warning, which
 * says that later orders and their Remittance Fee will go to other agents.
 */
export function buildRemittanceAgentSlaWarningEmail(
  locale: EmailLocale,
  input: {
    name: string | null | undefined;
    reference: string;
    slaDeadlineAt: Date;
    final: boolean;
  }
): BuiltEmail {
  const prefix = input.final ? 'remitSlaFinal' : 'remitSlaReminder';
  const vars = {
    reference: input.reference,
    deadline: formatEmailDateTime(input.slaDeadlineAt, locale),
  };
  return remittanceEmail(createContext(locale), {
    name: input.name,
    subject: [`${prefix}.subject`, vars],
    heading: `${prefix}.heading`,
    lines: input.final
      ? [['remitSlaFinal.body', vars], ['remitSlaFinal.loss']]
      : [['remitSlaReminder.body', vars]],
    link: [AGENT_PAGE_PATH, 'remitAgent.open'],
  });
}

/** `REMITTANCE_AGENT_AUTO_PAUSED`: to the paused agent. */
export function buildRemittanceAgentAutoPausedEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; reference: string | null }
): BuiltEmail {
  const lines: RemittanceLine[] = [
    ['remitPaused.body'],
    ['remitPaused.resume'],
  ];
  if (input.reference) {
    lines.push(['caseMail.reference', { ref: input.reference }]);
  }
  return remittanceEmail(createContext(locale), {
    name: input.name,
    subject: ['remitPaused.subject'],
    heading: 'remitPaused.heading',
    lines,
    link: [AGENT_PAGE_PATH, 'remitAgent.open'],
  });
}

/** `REMITTANCE_ADMIN_URGENT`: to each administrator. Nothing about the buyer or the agent. */
export function buildRemittanceAdminUrgentEmail(
  locale: EmailLocale,
  input: { name: string | null | undefined; reference: string }
): BuiltEmail {
  const vars = { reference: input.reference };
  return remittanceEmail(createContext(locale), {
    name: input.name,
    subject: ['remitAdmin.subject', vars],
    heading: 'remitAdmin.heading',
    lines: [['remitAdmin.body', vars]],
    link: [REMITTANCE_ADMIN_PATH, 'remitAdmin.open'],
  });
}
