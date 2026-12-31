/**
 * @jest-environment node
 */
/**
 * Every live e-mail, built in every one of the 19 locales. The catalog tests
 * hold the texts; these hold what the builders do with them: nothing left
 * unfilled, everything a person or a provider supplied escaped, the document
 * stamped with its language and direction, and the user's own date, time and
 * money formats applied.
 */
import {
  EMAIL_LANGUAGES,
  type EmailLanguage,
  type EmailLocale,
} from '@/lib/email/i18n/languages';
import { EMAIL_CATALOGS } from '@/lib/email/i18n/catalog';
import {
  buildAccountDeletionEmail,
  buildAffiliateCommissionEmail,
  buildAffiliateWelcomeEmail,
  buildCancellationEmail,
  buildNewDeviceLoginEmail,
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
  buildPaymentFailedEmail,
  buildPaymentReceiptEmail,
  buildPayoutDetailsChangedEmail,
  buildPlanSwitchScheduledEmail,
  buildResellerAdminQueueEmail,
  buildResellerAppealDecidedEmail,
  buildResellerAppealFiledEmail,
  buildResellerClaimClosedEmail,
  buildResellerCodeRedeemedEmail,
  buildResellerCodeReportedEmail,
  buildResellerCustomerWaitingEmail,
  buildSampleTrialEndingReminderEmail,
  buildSampleTrialStartedEmail,
  buildSubscriptionCanceledEmail,
  buildSubscriptionConfirmationEmail,
  buildSubscriptionResumedEmail,
  buildSubscriptionUpgradedEmail,
  buildTwoFactorDisabledEmail,
  buildTwoFactorEnabledEmail,
  buildVerificationEmail,
  buildWelcomeEmail,
  type BuiltEmail,
} from '@/lib/email/i18n/templates';

const when = new Date('2026-10-23T09:30:00.000Z');

const details = {
  device: 'Desktop',
  browser: 'Chrome 130',
  os: 'Windows 11',
  location: 'Bangkok, Bangkok, Thailand',
  ipAddress: '203.0.113.7',
  timestamp: when,
};

const BUILDERS: Record<string, (locale: EmailLocale) => BuiltEmail> = {
  welcome: (l) => buildWelcomeEmail(l, { name: 'Ada' }),
  resellerRedeemed: (l) =>
    buildResellerCodeRedeemedEmail(l, {
      name: 'Ada',
      days: 30,
      expiresAt: new Date('2027-01-15T12:00:00.000Z'),
    }),
  resellerCustomerWaiting: (l) =>
    buildResellerCustomerWaitingEmail(l, {
      name: 'Ada',
      sequenceLabel: 'TON-001',
    }),
  resellerClaimClosed: (l) =>
    buildResellerClaimClosedEmail(l, {
      name: 'Ada',
      codeLast4: 'GHJK',
      partnerHandle: 'TON',
    }),
  resellerCodeReported: (l) =>
    buildResellerCodeReportedEmail(l, {
      name: 'Ada',
      kind: 'NOT_FOUND',
      handle: null,
    }),
  resellerAdminQueue: (l) =>
    buildResellerAdminQueueEmail(l, {
      name: 'Ada',
      pendingPayments: 3,
      waitingBuyers: 2,
    }),
  resellerAppealFiled: (l) =>
    buildResellerAppealFiledEmail(l, { name: 'Ada', handle: 'TON' }),
  resellerAppealGranted: (l) =>
    buildResellerAppealDecidedEmail(l, {
      name: 'Ada',
      granted: true,
      days: 30,
    }),
  resellerAppealRejected: (l) =>
    buildResellerAppealDecidedEmail(l, {
      name: 'Ada',
      granted: false,
      days: null,
    }),
  sampleStarted: (l) =>
    buildSampleTrialStartedEmail(l, {
      name: 'Ada',
      days: 7,
      expiresAt: new Date('2026-12-30T03:30:00.000Z'),
    }),
  sampleEnding: (l) =>
    buildSampleTrialEndingReminderEmail(l, {
      name: 'Ada',
      endsAt: new Date('2026-12-30T03:30:00.000Z'),
    }),
  affiliateWelcome: (l) =>
    buildAffiliateWelcomeEmail(l, { name: 'Ada', codesDistributed: 12 }),
  verification: (l) =>
    buildVerificationEmail(l, {
      name: 'Ada',
      verificationUrl: 'https://app.test/verify-email?token=abc',
    }),
  passwordReset: (l) =>
    buildPasswordResetEmail(l, {
      name: 'Ada',
      resetUrl: 'https://app.test/reset-password?token=abc',
    }),
  accountDeletion: (l) =>
    buildAccountDeletionEmail(l, {
      name: 'Ada',
      confirmationUrl: 'https://app.test/delete/confirm?token=abc',
      cancelUrl: 'https://app.test/delete/cancel?token=abc',
      expiresAt: when,
    }),
  newDevice: (l) => buildNewDeviceLoginEmail(l, { name: 'Ada', details }),
  passwordChanged: (l) =>
    buildPasswordChangedEmail(l, {
      name: 'Ada',
      ipAddress: '203.0.113.7',
      location: 'Bangkok, Thailand',
      timestamp: when,
    }),
  twoFactorEnabled: (l) =>
    buildTwoFactorEnabledEmail(l, {
      name: 'Ada',
      ipAddress: '203.0.113.7',
      location: 'Bangkok, Thailand',
      timestamp: when,
    }),
  twoFactorDisabled: (l) =>
    buildTwoFactorDisabledEmail(l, {
      name: 'Ada',
      ipAddress: '203.0.113.7',
      location: 'Bangkok, Thailand',
      timestamp: when,
    }),
  payoutDetailsChanged: (l) =>
    buildPayoutDetailsChangedEmail(l, {
      name: 'Ada',
      changedAt: when,
      holdUntil: new Date(when.getTime() + 72 * 60 * 60 * 1000),
      holdHours: 72,
    }),
  subscriptionPro: (l) =>
    buildSubscriptionConfirmationEmail(l, {
      name: 'Ada',
      plan: 'PRO',
      billingPeriod: 'monthly',
      priceUsd: 35,
    }),
  subscriptionProThreeDay: (l) =>
    buildSubscriptionConfirmationEmail(l, {
      name: 'Ada',
      plan: 'PRO',
      billingPeriod: 'three_day',
      priceUsd: 1.99,
    }),
  subscriptionFree: (l) =>
    buildSubscriptionConfirmationEmail(l, {
      name: 'Ada',
      plan: 'FREE',
      billingPeriod: 'monthly',
      priceUsd: 35,
    }),
  cancellation: (l) => buildCancellationEmail(l, { name: 'Ada' }),
  paymentFailed: (l) =>
    buildPaymentFailedEmail(l, {
      name: 'Ada',
      reason: 'Your card was declined.',
      price: 35,
      billingPeriod: 'monthly',
    }),
  paymentFailedThreeDay: (l) =>
    buildPaymentFailedEmail(l, {
      name: 'Ada',
      reason: 'Your card was declined.',
      price: 1.99,
      billingPeriod: 'three_day',
    }),
  paymentReceipt: (l) =>
    buildPaymentReceiptEmail(l, {
      name: 'Ada',
      amount: 35,
      nextBillingDate: when,
      invoiceUrl: 'https://pay.test/invoice.pdf',
    }),
  subscriptionCanceled: (l) =>
    buildSubscriptionCanceledEmail(l, {
      name: 'Ada',
      plan: 'PRO',
      cancelAt: when,
    }),
  subscriptionResumed: (l) =>
    buildSubscriptionResumedEmail(l, {
      name: 'Ada',
      plan: 'PRO',
      nextBillingDate: when,
    }),
  subscriptionUpgraded: (l) =>
    buildSubscriptionUpgradedEmail(l, {
      name: 'Ada',
      plan: 'PRO',
      amountCharged: 270.35,
      yearlyPriceUsd: 290,
      nextBillingDate: when,
      inTrial: false,
    }),
  subscriptionUpgradedInTrial: (l) =>
    buildSubscriptionUpgradedEmail(l, {
      name: 'Ada',
      plan: 'PRO',
      amountCharged: 0,
      yearlyPriceUsd: 290,
      nextBillingDate: when,
      inTrial: true,
    }),
  planSwitchScheduled: (l) =>
    buildPlanSwitchScheduledEmail(l, {
      name: 'Ada',
      plan: 'PRO',
      effectiveDate: when,
      monthlyPriceUsd: 29,
    }),
  affiliateCommission: (l) =>
    buildAffiliateCommissionEmail(l, {
      name: 'Ada',
      code: 'ADA20',
      commissionAmount: 7,
      totalEarnings: 70.5,
      commissionPercent: 20,
    }),
};

const builderNames = Object.keys(BUILDERS);

describe.each([...EMAIL_LANGUAGES])('%s', (language) => {
  const locale: EmailLocale = { language };

  it.each(builderNames)('builds %s with nothing left unfilled', (name) => {
    const email = (BUILDERS[name] as (l: EmailLocale) => BuiltEmail)(locale);
    for (const part of [email.subject, email.html, email.text]) {
      expect(part).not.toMatch(/\{\w+\}/);
      expect(part).not.toContain('**');
      expect(part).not.toContain('undefined');
      expect(part).not.toContain('[object Object]');
    }
    expect(email.subject.trim()).not.toBe('');
    expect(email.text.trim()).not.toBe('');
    // the text part carries no markup
    expect(email.text).not.toMatch(/<\/?[a-z][^>]*>/i);
  });

  it('stamps the document with its language, and right-to-left only where it reads that way', () => {
    const { html } = BUILDERS['verification']!(locale);
    expect(html).toContain(`<html lang="${language}"`);
    const rtl = language === 'ar' || language === 'ur';
    expect(html.includes('dir="rtl"')).toBe(rtl);
  });
});

describe('the confirmation e-mail claims no API request limit', () => {
  // No request is counted per hour. Every locale writes "API" in Latin letters,
  // so its absence covers all 19 translations of the old line.
  it.each([...EMAIL_LANGUAGES])('for either plan, in %s', (language) => {
    for (const name of ['subscriptionPro', 'subscriptionFree']) {
      const email = (BUILDERS[name] as (l: EmailLocale) => BuiltEmail)({
        language,
      });
      expect(email.html).not.toMatch(/\bAPI/);
      expect(email.text).not.toMatch(/\bAPI/);
    }
  });
});

describe('the confirmation e-mail claims no priority support or data export', () => {
  // Neither is built (Decision Q3). Each translation is matched in its own
  // words: the English phrases alone would pass on the Thai mail either way.
  const banned: [EmailLanguage, RegExp[]][] = [
    ['en-US', [/priority support/i, /data export/i]],
    [
      'th',
      [
        /priority support/i,
        /data export/i,
        /การสนับสนุนแบบเร่งด่วน/,
        /การส่งออกข้อมูล/,
      ],
    ],
  ];

  it.each(banned)('in %s', (language, claims) => {
    for (const name of ['subscriptionPro', 'subscriptionProThreeDay']) {
      const email = (BUILDERS[name] as (l: EmailLocale) => BuiltEmail)({
        language,
      });
      for (const claim of claims) {
        expect(email.html).not.toMatch(claim);
        expect(email.text).not.toMatch(claim);
      }
    }
  });

  it.each([...EMAIL_LANGUAGES])(
    'and lists exactly the four built PRO features in %s',
    (language) => {
      const { html } = (
        BUILDERS['subscriptionPro'] as (l: EmailLocale) => BuiltEmail
      )({ language });
      expect(html.match(/<li\b/g)).toHaveLength(4);
    }
  );
});

describe('the payment-failed button (Manage Subscription B4)', () => {
  // It used to open /settings?tab=billing, which the settings hub ignores: the
  // reader landed on the hub, one more click from the page that holds
  // "Pay now" and "Update card".
  it.each([...EMAIL_LANGUAGES])(
    'opens the billing page itself, for the monthly and the 3-day plan, in %s',
    (language) => {
      for (const name of ['paymentFailed', 'paymentFailedThreeDay']) {
        const email = (BUILDERS[name] as (l: EmailLocale) => BuiltEmail)({
          language,
        });
        expect(email.html).toMatch(/href="[^"]*\/settings\/billing"/);
        expect(email.html).not.toContain('tab=billing');
        expect(email.text).toContain('/settings/billing');
        expect(email.text).not.toContain('tab=billing');
      }
    }
  );
});

describe('the cancellation and resume e-mails (Manage Subscription S2, W3/W4)', () => {
  // "Cancel scheduled" is the existing "canceled" e-mail with the date PRO ends.
  it.each([...EMAIL_LANGUAGES])(
    'the cancel-scheduled mail names the date PRO ends, in %s',
    (language) => {
      const email = BUILDERS['subscriptionCanceled']!({ language });
      expect(email.html).toContain('2026');
      expect(email.text).toContain('2026');
      expect(email.html).toMatch(/href="[^"]*\/settings\/billing"/);
    }
  );

  it.each([...EMAIL_LANGUAGES])(
    'the resume mail names the renewal date and links to billing, in %s',
    (language) => {
      const email = BUILDERS['subscriptionResumed']!({ language });
      expect(email.html).toContain('2026');
      expect(email.text).toContain('2026');
      expect(email.html).toMatch(/href="[^"]*\/settings\/billing"/);
      expect(email.html).toContain('PRO');
    }
  );

  it.each([...EMAIL_LANGUAGES].filter((l) => l !== 'en-US' && l !== 'en-GB'))(
    'the resume mail is written in the reader’s language, not English, in %s',
    (language) => {
      const english = BUILDERS['subscriptionResumed']!({ language: 'en-US' });
      const email = BUILDERS['subscriptionResumed']!({ language });
      expect(email.subject).not.toBe(english.subject);
      expect(email.html).not.toContain('Subscription Resumed');
      expect(email.html).not.toContain('Open billing settings');
    }
  );

  it('writes the resume mail in English exactly as agreed', () => {
    const email = BUILDERS['subscriptionResumed']!({ language: 'en-US' });
    expect(email.subject).toBe(
      'Your PRO subscription will continue - DavinTrade'
    );
    expect(email.html).toContain('Subscription Resumed');
    expect(email.html).toContain(
      'Your <strong>PRO</strong> subscription will continue.'
    );
    expect(email.html).toContain(
      '<strong>Next Billing Date:</strong> October 23, 2026'
    );
    expect(email.html).toContain(
      'Your cancellation has been withdrawn. You keep full PRO access and your subscription renews automatically on October 23, 2026.'
    );
  });

  it("prints the renewal date in the reader's own date format and timezone", () => {
    const email = buildSubscriptionResumedEmail(
      { language: 'de', timezone: 'Asia/Bangkok', dateFormat: 'DMY' },
      { name: 'Ada', plan: 'PRO', nextBillingDate: when }
    );
    expect(email.html).toContain('23/10/2026');
    expect(email.html).not.toContain('October 23, 2026');
  });

  it('escapes the name a person supplied', () => {
    const email = buildSubscriptionResumedEmail(
      { language: 'en-US' },
      {
        name: '<img src=x onerror=alert(1)>',
        plan: 'PRO',
        nextBillingDate: when,
      }
    );
    expect(email.html).not.toContain('<img src=x');
    expect(email.html).toContain('&lt;img');
  });
});

describe('the plan-change e-mails (Manage Subscription S3, W5a/W5b)', () => {
  it.each([...EMAIL_LANGUAGES])(
    'the upgrade mail names what was charged, the yearly price, the next billing date and links to billing, in %s',
    (language) => {
      const email = BUILDERS['subscriptionUpgraded']!({ language });
      expect(email.html).toContain('2026');
      expect(email.html).toMatch(/270|２７０/);
      expect(email.html).toMatch(/290|２９０/);
      expect(email.html).toMatch(/href="[^"]*\/settings\/billing"/);
      expect(email.html).toContain('PRO');
      expect(email.text).toContain('2026');
    }
  );

  it.each([...EMAIL_LANGUAGES])(
    'the free-trial upgrade mail says nothing was charged and gives the first charge date, in %s',
    (language) => {
      const trial = BUILDERS['subscriptionUpgradedInTrial']!({ language });
      const paid = BUILDERS['subscriptionUpgraded']!({ language });
      expect(trial.html).toContain('2026');
      expect(trial.html).not.toBe(paid.html);
    }
  );

  it.each([...EMAIL_LANGUAGES])(
    'the switch-scheduled mail names the switch date and the monthly price and links to billing, in %s',
    (language) => {
      const email = BUILDERS['planSwitchScheduled']!({ language });
      expect(email.html).toContain('2026');
      expect(email.html).toMatch(/29|２９/);
      expect(email.html).toMatch(/href="[^"]*\/settings\/billing"/);
      expect(email.html).toContain('PRO');
      expect(email.text).toContain('2026');
    }
  );

  it.each([...EMAIL_LANGUAGES].filter((l) => l !== 'en-US' && l !== 'en-GB'))(
    'both mails are written in the reader’s language, not English, in %s',
    (language) => {
      for (const name of [
        'subscriptionUpgraded',
        'subscriptionUpgradedInTrial',
        'planSwitchScheduled',
      ]) {
        const english = BUILDERS[name]!({ language: 'en-US' });
        const email = BUILDERS[name]!({ language });
        expect(email.subject).not.toBe(english.subject);
        expect(email.html).not.toContain('Switched to Yearly Billing');
        expect(email.html).not.toContain('Switch to Monthly Billing Scheduled');
        expect(email.html).not.toContain('Open billing settings');
      }
    }
  );

  it('writes the upgrade mail in English exactly as agreed', () => {
    const email = BUILDERS['subscriptionUpgraded']!({ language: 'en-US' });
    expect(email.subject).toBe('You are now on yearly billing - DavinTrade');
    expect(email.html).toContain('Switched to Yearly Billing');
    expect(email.html).toContain(
      'Your <strong>PRO</strong> subscription now bills yearly.'
    );
    expect(email.html).toContain('<strong>Charged today:</strong> $270.35');
    expect(email.html).toContain('<strong>Yearly price:</strong> $290.00');
    expect(email.html).toContain(
      '<strong>Next billing date:</strong> October 23, 2026'
    );
    expect(email.html).toContain(
      "Today's charge is the yearly price minus the credit for the unused part of your current monthly period."
    );
  });

  it('writes the free-trial upgrade mail in English: nothing charged, first charge on the date', () => {
    const email = BUILDERS['subscriptionUpgradedInTrial']!({
      language: 'en-US',
    });
    expect(email.html).toContain('<strong>Charged today:</strong> $0.00');
    expect(email.html).toContain(
      '<strong>First charge:</strong> October 23, 2026'
    );
    expect(email.html).toContain(
      'Your free trial continues and nothing was charged today. Your first charge, at the yearly price, is on October 23, 2026.'
    );
    expect(email.html).not.toContain('Next billing date');
  });

  it('writes the switch-scheduled mail in English exactly as agreed', () => {
    const email = BUILDERS['planSwitchScheduled']!({ language: 'en-US' });
    expect(email.subject).toBe(
      'Your switch to monthly billing is scheduled - DavinTrade'
    );
    expect(email.html).toContain('Switch to Monthly Billing Scheduled');
    expect(email.html).toContain(
      'Your <strong>PRO</strong> subscription will switch to monthly billing on October 23, 2026.'
    );
    expect(email.html).toContain(
      '<strong>Switch date:</strong> October 23, 2026'
    );
    expect(email.html).toContain(
      '<strong>Monthly price from then:</strong> $29.00'
    );
    expect(email.html).toContain(
      'You keep your yearly access until October 23, 2026. Nothing is charged or refunded now, and there is no credit for the current year.'
    );
    expect(email.html).toContain(
      'Changed your mind? You can keep yearly billing before then.'
    );
  });

  it("prints the dates in the reader's own date format and timezone, and the amounts in USD formats of the language", () => {
    const upgraded = buildSubscriptionUpgradedEmail(
      { language: 'de', timezone: 'Asia/Bangkok', dateFormat: 'DMY' },
      {
        name: 'Ada',
        plan: 'PRO',
        amountCharged: 270.35,
        yearlyPriceUsd: 290,
        nextBillingDate: when,
        inTrial: false,
      }
    );
    expect(upgraded.html).toContain('23/10/2026');
    expect(upgraded.html).not.toContain('October 23, 2026');
    expect(upgraded.html).toContain('270,35');

    const switched = buildPlanSwitchScheduledEmail(
      { language: 'de', timezone: 'Asia/Bangkok', dateFormat: 'DMY' },
      { name: 'Ada', plan: 'PRO', effectiveDate: when, monthlyPriceUsd: 29 }
    );
    expect(switched.html).toContain('23/10/2026');
    expect(switched.html).toContain('29,00');
  });

  it('escapes the name a person supplied', () => {
    const upgraded = buildSubscriptionUpgradedEmail(
      { language: 'en-US' },
      {
        name: '<img src=x onerror=alert(1)>',
        plan: 'PRO',
        amountCharged: 1,
        yearlyPriceUsd: 290,
        nextBillingDate: when,
        inTrial: false,
      }
    );
    const switched = buildPlanSwitchScheduledEmail(
      { language: 'en-US' },
      {
        name: '<img src=x onerror=alert(1)>',
        plan: 'PRO',
        effectiveDate: when,
        monthlyPriceUsd: 29,
      }
    );
    for (const email of [upgraded, switched]) {
      expect(email.html).not.toContain('<img src=x');
      expect(email.html).toContain('&lt;img');
    }
  });
});

describe("the reader's language reaches the message", () => {
  it('writes the sign-in alert in Thai', () => {
    const email = BUILDERS['newDevice']!({ language: 'th' });
    expect(email.subject).toBe(
      'การแจ้งเตือนความปลอดภัย: ตรวจพบการเข้าสู่ระบบจากอุปกรณ์ใหม่'
    );
    expect(email.html).toContain('ตรวจพบการเข้าสู่ระบบจากอุปกรณ์ใหม่');
    expect(email.html).toContain('คอมพิวเตอร์ตั้งโต๊ะ'); // "Desktop"
    expect(email.html).not.toContain('New Device Login Detected');
  });

  it('writes the account-deletion mail in Spanish, with both links', () => {
    const email = BUILDERS['accountDeletion']!({ language: 'es' });
    expect(email.subject).toBe(
      'Confirma la eliminación de tu cuenta - DavinTrade'
    );
    expect(email.html).toContain('Confirmar eliminación de la cuenta');
    expect(email.html).toContain('Cancelar la solicitud de eliminación');
    expect(email.html).toContain(
      'href="https://app.test/delete/confirm?token=abc"'
    );
    expect(email.html).toContain(
      'href="https://app.test/delete/cancel?token=abc"'
    );
    expect(email.html).not.toContain('Confirm Account Deletion');
  });

  it('keeps English exactly as it was for a reader with no preferences', () => {
    const email = BUILDERS['verification']!({ language: 'en-US' });
    expect(email.subject).toBe('Verify Your Email - DavinTrade');
    expect(email.html).toContain('Verify Your Email Address');
    expect(email.html).toContain('This link will expire in 24 hours.');
  });

  it('translates the "User" the callers pass for an account without a name', () => {
    const named = buildWelcomeEmail({ language: 'de' }, { name: 'Ada' });
    const anonymous = buildWelcomeEmail({ language: 'de' }, { name: 'User' });
    const missing = buildWelcomeEmail({ language: 'de' }, { name: null });
    expect(named.html).toContain('Willkommen bei DavinTrade, Ada!');
    expect(anonymous.html).toContain('Willkommen bei DavinTrade, Nutzer!');
    expect(missing.html).toContain('Nutzer!');
  });

  it("puts right-to-left readers' tables and lists on the right side", () => {
    const arabic = BUILDERS['newDevice']!({ language: 'ar' }).html;
    expect(arabic).toContain('dir="rtl"');
    expect(arabic).toContain('padding-right: 20px');
    expect(arabic).toContain('text-align: left');
    const english = BUILDERS['newDevice']!({ language: 'en-US' }).html;
    expect(english).toContain('padding-left: 20px');
    expect(english).toContain('text-align: right');
  });

  it('isolates Latin and numeric values in a right-to-left message, and only there', () => {
    const arabic = buildNewDeviceLoginEmail(
      {
        language: 'ar',
        timezone: 'Asia/Dubai',
        dateFormat: 'DMY',
        timeFormat: '12h',
      },
      { name: 'Ali', details }
    ).html;
    // the time keeps its own order instead of being reflowed by the sentence
    // the zone's short name comes from the runtime's ICU data ("GST" on older
    // data, "غرينتش+4" on newer), so only the date and time are pinned
    expect(arabic).toMatch(/<bdi>23\/10\/2026 1:30 PM [^<]+<\/bdi>/);
    expect(arabic).toContain('<bdi>203.0.113.7</bdi>');
    expect(arabic).toContain('مرحبًا <bdi>Ali</bdi>');
    // ...and left-to-right output is untouched
    for (const language of ['en-US', 'th', 'de', 'ja'] as const) {
      expect(BUILDERS['newDevice']!({ language }).html).not.toContain('<bdi>');
    }
  });

  it('isolates the expiry date inside the Urdu deletion sentence', () => {
    const { html } = BUILDERS['accountDeletion']!({ language: 'ur' });
    expect(html).toMatch(/<bdi>[^<]*2026[^<]*<\/bdi>/);
  });
});

describe("the reader's formats reach the message", () => {
  const thai: EmailLocale = {
    language: 'th',
    timezone: 'Asia/Bangkok',
    dateFormat: 'DMY',
    timeFormat: '24h',
  };

  it("shows the sign-in time in the reader's timezone, date format and clock", () => {
    const { html } = buildNewDeviceLoginEmail(thai, { name: 'Ada', details });
    expect(html).toContain('23/10/2026 16:30 GMT+7');
  });

  it('shows the deletion link expiry the same way', () => {
    const { html } = buildAccountDeletionEmail(
      {
        language: 'en-US',
        timezone: 'America/New_York',
        dateFormat: 'MDY',
        timeFormat: '12h',
      },
      {
        name: 'Ada',
        confirmationUrl: 'https://a.test/c',
        cancelUrl: 'https://a.test/x',
        expiresAt: when,
      }
    );
    expect(html).toContain('10/23/2026 5:30 AM');
  });

  it("writes the receipt amount and dates in the reader's formats, still in USD", () => {
    const german = buildPaymentReceiptEmail(
      {
        language: 'de',
        timezone: 'Europe/Berlin',
        dateFormat: 'DMY',
        timeFormat: '24h',
      },
      { name: 'Ada', amount: 35, nextBillingDate: when, paidAt: when }
    );
    expect(german.html).toMatch(/35,00\s?\$/);
    expect(german.html).toContain('23/10/2026');
    const english = buildPaymentReceiptEmail(
      { language: 'en-US' },
      { name: 'Ada', amount: 35, nextBillingDate: when, paidAt: when }
    );
    expect(english.html).toContain('$35.00');
    expect(english.html).toContain('October 23, 2026');
  });

  it("prices the subscription per period in the reader's number format", () => {
    const pro = (
      language: EmailLanguage,
      billingPeriod: 'monthly' | 'yearly'
    ): string =>
      buildSubscriptionConfirmationEmail(
        { language },
        {
          name: 'Ada',
          plan: 'PRO',
          billingPeriod,
          priceUsd: billingPeriod === 'yearly' ? 350 : 35,
        }
      ).html;
    expect(pro('en-US', 'monthly')).toContain('$35/month');
    expect(pro('en-US', 'yearly')).toContain('$350/year');
    expect(pro('de', 'monthly')).toMatch(/35\s?\$\/Monat/);
    expect(pro('fr', 'yearly')).toMatch(/350[\s  ]?\$US\/an/);
  });

  it('prices the 3-day plan per 3 days, in every locale', () => {
    const billing = (language: EmailLanguage): string =>
      buildSubscriptionConfirmationEmail(
        { language },
        { name: 'Ada', plan: 'PRO', billingPeriod: 'three_day', priceUsd: 1.99 }
      ).html;
    expect(billing('en-US')).toContain('$1.99/3 days');
    expect(billing('en-GB')).toContain('$1.99/3 days');
    expect(billing('de')).toMatch(/1,99\s?\$\/3 Tage/);
    expect(billing('ja')).toContain('／3日');
    expect(billing('ko')).toContain('3일 US$1.99');
    for (const language of EMAIL_LANGUAGES) {
      expect(billing(language)).not.toContain('{price}');
    }
    const failed = buildPaymentFailedEmail(
      { language: 'en-US' },
      {
        name: 'Ada',
        reason: 'Declined',
        price: 1.99,
        billingPeriod: 'three_day',
      }
    );
    expect(failed.html).toContain('$1.99/3 days');
    expect(failed.html).not.toContain('/month');
  });

  it('leaves the free-trial notice out of the 3-day plan, which is charged at checkout', () => {
    const trialNotice = 'color: #22c55e; font-weight: 600;';
    const build = (
      language: EmailLanguage,
      billingPeriod: 'monthly' | 'yearly' | 'three_day'
    ): string =>
      buildSubscriptionConfirmationEmail(
        { language },
        { name: 'Ada', plan: 'PRO', billingPeriod, priceUsd: 35 }
      ).html;
    for (const language of EMAIL_LANGUAGES) {
      expect(build(language, 'monthly')).toContain(trialNotice);
      expect(build(language, 'yearly')).toContain(trialNotice);
      expect(build(language, 'three_day')).not.toContain(trialNotice);
    }
    expect(build('en-US', 'three_day')).not.toContain('7-Day Free Trial');
  });

  it('leaves the free-trial notice out when told the payment has no trial (a bank transfer)', () => {
    const trialNotice = 'color: #22c55e; font-weight: 600;';
    const build = (showTrial?: boolean): string =>
      buildSubscriptionConfirmationEmail(
        { language: 'en-US' },
        {
          name: 'Ada',
          plan: 'PRO',
          billingPeriod: 'four_month',
          priceUsd: 95,
          ...(showTrial === undefined ? {} : { showTrial }),
        }
      ).html;
    expect(build()).toContain(trialNotice);
    expect(build(true)).toContain(trialNotice);
    expect(build(false)).not.toContain(trialNotice);
    expect(build(false)).not.toContain('7-Day Free Trial');
  });

  describe('days kept from an earlier plan or trial', () => {
    const endsAt = new Date('2027-05-31T00:00:00.000Z');
    const build = (
      locale: EmailLocale,
      carry?: { days: number; endsAt: Date }
    ): string =>
      buildSubscriptionConfirmationEmail(locale, {
        name: 'Ada',
        plan: 'PRO',
        billingPeriod: 'four_month',
        priceUsd: 95,
        showTrial: false,
        ...(carry ? { carry } : {}),
      }).html;

    it("says how many days were carried over and when PRO now ends, in the reader's zone and date format", () => {
      const html = build(
        {
          language: 'en-US',
          timezone: 'Asia/Bangkok',
          dateFormat: 'DMY',
          timeFormat: '24h',
        },
        { days: 47, endsAt }
      );
      expect(html).toContain('Days carried over:');
      expect(html).toContain('47');
      // 00:00 UTC is 07:00 in Bangkok; day first, 24-hour clock
      expect(html).toContain('31/05/2027 07:00');
      expect(html).toContain('Your PRO now runs until:');
      expect(html).toContain('your new payment starts after them');
    });

    it('is left out when no days were carried', () => {
      const html = build({ language: 'en-US' });
      expect(html).not.toContain('Days carried over');
    });

    it.each([...EMAIL_LANGUAGES])(
      'is written in %s with both figures filled in',
      (language) => {
        const html = build({ language }, { days: 47, endsAt });
        expect(html).toContain('47');
        expect(html).toContain('2027');
        expect(html).not.toContain('{days}');
        expect(html).not.toContain('{date}');
        expect(html).not.toContain('**');
      }
    );
  });

  it('leaves the commission rate out when it is not known, instead of guessing', () => {
    const base = {
      name: 'Ada',
      code: 'ADA20',
      commissionAmount: 7,
      totalEarnings: 70,
    };
    const known = buildAffiliateCommissionEmail(
      { language: 'en-US' },
      { ...base, commissionPercent: 25 }
    );
    const unknown = buildAffiliateCommissionEmail({ language: 'en-US' }, base);
    expect(known.html).toContain('25% of subscription revenue');
    expect(unknown.html).not.toContain('Commission Rate');
    expect(unknown.html).not.toContain('20%');
  });
});

describe('the reseller pass activated e-mail (Reseller M2b)', () => {
  const ends = new Date('2027-01-15T12:00:00.000Z');

  it.each([...EMAIL_LANGUAGES])(
    'in %s prints the days and the date, and no price, money sign, wholesale figure or code',
    (language) => {
      const locale = { language } as EmailLocale;
      const mail = buildResellerCodeRedeemedEmail(locale, {
        name: 'Ada',
        days: 30,
        expiresAt: ends,
      });
      const all = `${mail.subject}\n${mail.html}\n${mail.text}`;
      expect(all).toContain('30');
      expect(all).toMatch(/2027|15/);
      expect(all).not.toMatch(
        /\$|USD|usd|wholesale|DAVIN-|\{days\}|\{expiresAt\}/
      );
      expect(mail.subject).toContain('DavinTrade');
    }
  );

  it('uses only {days} and {expiresAt} as placeholders in every locale', () => {
    for (const language of EMAIL_LANGUAGES) {
      const catalog = EMAIL_CATALOGS[language] as Record<string, string>;
      for (const key of Object.keys(catalog).filter((k) =>
        k.startsWith('resellerRedeemed.')
      )) {
        const found = (catalog[key]!.match(/\{[A-Za-z]+\}/g) ?? []).filter(
          (p) => p !== '{days}' && p !== '{expiresAt}'
        );
        expect({ language, key, found }).toEqual({ language, key, found: [] });
      }
    }
  });

  it('escapes the recipient name', () => {
    const mail = buildResellerCodeRedeemedEmail(
      { language: 'en-US' } as EmailLocale,
      {
        name: '<b>Ada</b>',
        days: 30,
        expiresAt: ends,
      }
    );
    expect(mail.html).not.toContain('<b>Ada</b>');
  });
});

describe('the claim-on-redeem notices', () => {
  const builders = [
    'resellerCustomerWaiting',
    'resellerClaimClosed',
    'resellerCodeReported',
    'resellerAdminQueue',
  ];

  it.each([...EMAIL_LANGUAGES])(
    'in %s print no price, money sign or full code',
    (language) => {
      for (const name of builders) {
        const mail = BUILDERS[name]!({ language } as EmailLocale);
        const all = `${mail.subject}\n${mail.html}\n${mail.text}`;
        expect({ name, found: all.match(/\$|USD|wholesale|DAVIN-/) }).toEqual({
          name,
          found: null,
        });
      }
    }
  );

  it('link to the pages the reader needs', () => {
    const html = (name: string): string =>
      BUILDERS[name]!({ language: 'en-US' } as EmailLocale).html;
    expect(html('resellerCustomerWaiting')).toContain('/reseller/dashboard');
    expect(html('resellerClaimClosed')).toContain('/redeem"');
    expect(html('resellerClaimClosed')).toContain('/reseller/directory?q=TON');
    expect(html('resellerCodeReported')).toContain(
      '/admin/resellers/code-reports'
    );
    expect(html('resellerAdminQueue')).toContain('/admin/resellers/reports');
  });
});

describe('the payout-details notice (WS-9, CODE-06A)', () => {
  const changedAt = new Date('2026-10-23T09:30:00.000Z');
  const holdUntil = new Date('2026-10-26T09:30:00.000Z');
  const input = { name: 'Ada', changedAt, holdUntil, holdHours: 72 };

  it('says the payouts are on hold, for how long, and until when', () => {
    const { html, text, subject } = buildPayoutDetailsChangedEmail(
      {
        language: 'en-US',
        timezone: 'UTC',
        dateFormat: 'DMY',
        timeFormat: '24h',
      },
      input
    );
    expect(subject).toBe('Security Alert: Your Payout Details Were Changed');
    expect(html).toContain('on hold for 72 hours');
    expect(html).toContain('23/10/2026 09:30'); // the change
    expect(html).toContain('26/10/2026 09:30'); // the end of the hold
    expect(text).toContain('Payouts on hold until:');
  });

  it("shows both times in the reader's timezone and clock", () => {
    const { html } = buildPayoutDetailsChangedEmail(
      {
        language: 'th',
        timezone: 'Asia/Bangkok',
        dateFormat: 'DMY',
        timeFormat: '24h',
      },
      input
    );
    expect(html).toContain('23/10/2026 16:30 GMT+7');
    expect(html).toContain('26/10/2026 16:30 GMT+7');
  });

  it('sends the reader to the security settings, not to a payout page an attacker may be using', () => {
    const { html } = buildPayoutDetailsChangedEmail(
      { language: 'en-US' },
      input
    );
    expect(html).toContain('/settings/security');
    expect(html).not.toContain('/affiliate/settings/payout');
  });

  it('is written in the reader’s language', () => {
    const { subject, html } = buildPayoutDetailsChangedEmail(
      { language: 'es' },
      input
    );
    expect(subject).toBe('Alerta de seguridad: tus datos de pago han cambiado');
    expect(html).toContain('durante 72 horas');
  });

  it('takes no bank detail at all, so none can reach the message', () => {
    // The builder's input is the name and the two moments: nothing else is
    // accepted, and the output carries only those.
    const { html, text } = buildPayoutDetailsChangedEmail(
      { language: 'en-US' },
      input
    );
    for (const part of [html, text]) {
      expect(part).not.toMatch(/\d{6,}/); // no account, sort code or IBAN-like run
    }
  });
});

describe('the payout-details notice for a reseller account', () => {
  const input = {
    name: 'Ada',
    changedAt: new Date('2026-10-23T09:30:00.000Z'),
    holdUntil: new Date('2026-10-26T09:30:00.000Z'),
    holdHours: 72,
  };
  // How each catalog words "affiliate"; none of it belongs in a reseller's mail.
  const AFFILIATE_WORDING =
    /affiliat|afiliad|afiliat|afiliasi|affilié|Partnerkonto|アフィリエイト|제휴|联盟|聯盟|พาร์ตเนอร์|ortaklık|الشريك|एफ़िलिएट|ایفیلی|đối tác/i;

  it.each(Object.keys(EMAIL_CATALOGS) as EmailLanguage[])(
    'names the reseller account and links to its dashboard in %s',
    (language) => {
      const reseller = buildPayoutDetailsChangedEmail(
        { language },
        { ...input, accountKind: 'RESELLER' }
      );
      const affiliate = buildPayoutDetailsChangedEmail({ language }, input);

      expect(reseller.html).toContain('DavinTrade');
      expect(reseller.html).toContain('/reseller/dashboard');
      // the way to secure the account is still the first thing offered
      expect(reseller.html.indexOf('/settings/security')).toBeGreaterThan(-1);
      expect(reseller.html.indexOf('/settings/security')).toBeLessThan(
        reseller.html.indexOf('/reseller/dashboard')
      );
      for (const part of [reseller.subject, reseller.html, reseller.text]) {
        expect(part).not.toMatch(AFFILIATE_WORDING);
        expect(part).not.toMatch(/wholesale|USDT|\$\s?\d/i);
      }

      expect(affiliate.html).toMatch(AFFILIATE_WORDING);
      expect(affiliate.html).not.toContain('/reseller/');
    }
  );

  it('keeps the affiliate notice the same whether the kind is named or not', () => {
    expect(
      buildPayoutDetailsChangedEmail(
        { language: 'en-US' },
        { ...input, accountKind: 'AFFILIATE' }
      )
    ).toEqual(buildPayoutDetailsChangedEmail({ language: 'en-US' }, input));
  });
});

describe('what a person or a provider supplied is escaped', () => {
  const hostile = '<img src=x onerror="alert(1)">';

  it('escapes the name in the payout-details notice', () => {
    const { html } = buildPayoutDetailsChangedEmail(
      { language: 'en-US' },
      {
        name: hostile,
        changedAt: when,
        holdUntil: new Date(when.getTime() + 72 * 3600 * 1000),
        holdHours: 72,
      }
    );
    expect(html).not.toContain(hostile);
    expect(html).toContain('&lt;img');
  });

  it.each([
    [
      'welcome name',
      () => buildWelcomeEmail({ language: 'en-US' }, { name: hostile }),
    ],
    [
      'verification name',
      () =>
        buildVerificationEmail(
          { language: 'en-US' },
          { name: hostile, verificationUrl: 'https://a.test/?a=1&b="2"' }
        ),
    ],
    [
      'deletion links',
      () =>
        buildAccountDeletionEmail(
          { language: 'en-US' },
          {
            name: hostile,
            confirmationUrl: 'https://a.test/?a=1&b="2"',
            cancelUrl: 'https://a.test/c',
            expiresAt: when,
          }
        ),
    ],
    [
      'sign-in details',
      () =>
        buildNewDeviceLoginEmail(
          { language: 'en-US' },
          {
            name: 'Ada',
            details: {
              ...details,
              browser: hostile,
              os: hostile,
              location: hostile,
              ipAddress: hostile,
            },
          }
        ),
    ],
    [
      'payment reason',
      () =>
        buildPaymentFailedEmail(
          { language: 'en-US' },
          { name: 'Ada', reason: hostile, price: 35 }
        ),
    ],
    [
      'affiliate code',
      () =>
        buildAffiliateCommissionEmail(
          { language: 'en-US' },
          { name: 'Ada', code: hostile, commissionAmount: 1, totalEarnings: 1 }
        ),
    ],
  ])('%s', (_label, build) => {
    const { html } = build();
    expect(html).not.toContain('<img');
    expect(html).not.toContain('onerror="');
  });

  it("escapes a link's quotes and ampersands in the href", () => {
    const { html } = buildVerificationEmail(
      { language: 'en-US' },
      { name: 'Ada', verificationUrl: 'https://a.test/?a=1&b="2"' }
    );
    expect(html).toContain('href="https://a.test/?a=1&amp;b=&quot;2&quot;"');
  });
});

describe('values that arrive in English from the sender', () => {
  it('translates the device type and unknown places, and leaves proper names alone', () => {
    const { html } = buildNewDeviceLoginEmail(
      { language: 'es' },
      {
        name: 'Ada',
        details: {
          ...details,
          device: 'Mobile',
          location: 'Unknown, Unknown, Thailand',
          ipAddress: 'Unknown',
        },
      }
    );
    expect(html).toContain('Móvil');
    expect(html).toContain('Desconocido, Desconocido, Thailand');
    expect(html).toContain('Chrome 130');
    expect(html).toContain('Windows 11');
  });

  it('translates the "Unknown location" the password routes pass', () => {
    const { html } = buildPasswordChangedEmail(
      { language: 'fr' },
      {
        name: 'Ada',
        ipAddress: 'Unknown',
        location: 'Unknown location',
        timestamp: when,
      }
    );
    expect(html).toContain('Lieu inconnu');
    expect(html).toContain('Inconnu');
  });
});

describe('the plain-text part', () => {
  it('keeps the links and the figures, without markup or entities', () => {
    const { text } = BUILDERS['accountDeletion']!({ language: 'en-US' });
    expect(text).toContain(
      'Confirm Account Deletion (https://app.test/delete/confirm?token=abc)'
    );
    expect(text).toContain(
      'Cancel Deletion Request (https://app.test/delete/cancel?token=abc)'
    );
    expect(text).not.toContain('&amp;');
    const receipt = BUILDERS['paymentReceipt']!({ language: 'en-US' }).text;
    expect(receipt).toContain('Amount $35.00');
  });
});

describe('payment failed: a monthly plan that is no longer on sale', () => {
  const english =
    'Keep your monthly plan: pay the open invoice or update your card. If the plan is cancelled, you may not be able to return to monthly billing.';
  const build = (language: EmailLanguage, monthlyAtRisk?: boolean) =>
    buildPaymentFailedEmail(
      { language },
      {
        name: 'Ada',
        reason: 'Your card was declined.',
        price: 35,
        billingPeriod: 'monthly',
        monthlyAtRisk,
      }
    );

  it('words it in English as the billing page does', () => {
    expect(build('en-US', true).text).toContain(english);
    expect(build('en-US', true).html).toContain(english);
  });

  it.each(EMAIL_LANGUAGES)('says it in %s', (language) => {
    const sentence = EMAIL_CATALOGS[language]['paymentFailed.monthlyAtRisk'];
    expect(sentence).toBeTruthy();
    if (!language.startsWith('en')) expect(sentence).not.toBe(english);
    expect(build(language, true).text).toContain(sentence);
  });

  it.each([false, undefined])('says nothing when the flag is %s', (flag) => {
    expect(build('en-US', flag).text).not.toContain('monthly billing');
  });
});

describe('the support address', () => {
  const build = (name: string): BuiltEmail =>
    (BUILDERS[name] as (l: EmailLocale) => BuiltEmail)({ language: 'en-US' });

  it.each([
    'resellerRedeemed',
    'paymentFailed',
    'subscriptionCanceled',
    'subscriptionResumed',
    'subscriptionUpgraded',
    'planSwitchScheduled',
  ])('%s links to support@davintrade.app', (name) => {
    expect(build(name).html).toContain('mailto:support@davintrade.app');
  });

  it.each(builderNames)('%s names no address at the old domain', (name) => {
    const email = build(name);
    expect(email.html + email.text).not.toContain('@tradingalerts.com');
  });
});

describe('the link used when NEXTAUTH_URL is unset', () => {
  const configured = process.env['NEXTAUTH_URL'];
  beforeAll(() => {
    delete process.env['NEXTAUTH_URL'];
  });
  afterAll(() => {
    process.env['NEXTAUTH_URL'] = configured;
  });

  const build = (name: string): BuiltEmail =>
    (BUILDERS[name] as (l: EmailLocale) => BuiltEmail)({ language: 'en-US' });

  it('points at davintrade.app', () => {
    expect(build('cancellation').html).toContain('https://davintrade.app');
  });

  it.each(builderNames)('%s never points at the old domain', (name) => {
    const email = build(name);
    expect(email.html + email.text).not.toContain('tradingalerts.com');
  });
});

describe('the appeal e-mails (steps 4.5 and 6.5)', () => {
  const locale: EmailLocale = { language: 'en-US' };

  it('send the admin to the queue', () => {
    const mail = buildResellerAppealFiledEmail(locale, {
      name: 'Ada',
      handle: 'TON',
    });
    expect(mail.html).toContain('/admin/resellers/problem-cases');
    expect(mail.html).toContain('TON');
  });

  it.each([
    [true, 30],
    [false, null],
  ])(
    'send the buyer to /redeem and print no code or price (granted: %s)',
    (granted, days) => {
      const mail = buildResellerAppealDecidedEmail(locale, {
        name: 'Ada',
        granted,
        days,
      });
      expect(mail.html).toContain('/redeem');
      expect(`${mail.subject} ${mail.html}`).not.toMatch(/DTR-|DAVIN-|\$\d/);
    }
  );
});
