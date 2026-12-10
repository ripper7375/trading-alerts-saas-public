/**
 * WP-B4: the trial and renewal reminders, in the reader's language. The
 * in-app notice uses the same catalog, so it is checked here too.
 */

import { EMAIL_CATALOGS } from '@/lib/email/i18n/catalog';
import { EMAIL_LANGUAGES } from '@/lib/email/i18n/languages';
import { resolveEmailLocale } from '@/lib/email/i18n';
import {
  buildPrepaidExpiringReminderEmail,
  buildReminderNotice,
  buildTrialEndingReminderEmail,
} from '@/lib/email/i18n/templates';

const ENDS_AT = new Date('2026-12-20T03:30:00.000Z');
const en = resolveEmailLocale({});
const th = resolveEmailLocale({ language: 'th', timezone: 'Asia/Bangkok' });

// Set before the describe bodies build their e-mails.
const ENV_URL = process.env['NEXTAUTH_URL'];
process.env['NEXTAUTH_URL'] = 'https://app.example.test';
afterAll(() => {
  process.env['NEXTAUTH_URL'] = ENV_URL;
});

describe('trial-ending reminder', () => {
  const email = buildTrialEndingReminderEmail(en, {
    name: 'Ann',
    endsAt: ENDS_AT,
  });

  it('links to the payment page, not to a QR image', () => {
    expect(email.html).toContain(
      'href="https://app.example.test/checkout/transfer"'
    );
    expect(email.html).not.toContain('<img');
    expect(email.text).toContain('/checkout/transfer');
  });

  it('says when the trial ends, what the early payment gets and that nothing is charged otherwise', () => {
    expect(email.subject).toMatch(/free trial ends on .*2026/);
    expect(email.text).toContain('one extra month free');
    expect(email.text).toContain('Nothing is charged');
  });

  it('is written in Thai for a Thai reader', () => {
    const thai = buildTrialEndingReminderEmail(th, {
      name: null,
      endsAt: ENDS_AT,
    });
    expect(thai.subject).toContain('ช่วงทดลองใช้ฟรี');
    expect(thai.html).toContain('พร้อมเพย์');
  });

  it('escapes the name', () => {
    const evil = buildTrialEndingReminderEmail(en, {
      name: '<script>x</script>',
      endsAt: ENDS_AT,
    });
    expect(evil.html).not.toContain('<script>');
  });
});

describe('renewal reminder', () => {
  const email = buildPrepaidExpiringReminderEmail(en, {
    name: 'Ann',
    expiresAt: ENDS_AT,
  });

  it('says the period does not renew itself and that paying early loses no days', () => {
    expect(email.subject).toMatch(/PRO access ends on .*2026/);
    expect(email.text).toContain('does not renew automatically');
    expect(email.text).toContain('lose no days');
    expect(email.html).toContain(
      'href="https://app.example.test/checkout/transfer"'
    );
  });

  it('does not offer the trial bonus', () => {
    expect(email.text).not.toContain('extra month');
  });
});

describe('the in-app notice', () => {
  it('has a title, a body with the date, and the same payment page', () => {
    const notice = buildReminderNotice(en, 'trial', ENDS_AT);
    expect(notice.title).toBe('Your free trial is ending');
    expect(notice.body).toContain('2026');
    expect(notice.link).toBe('/checkout/transfer');
    expect(buildReminderNotice(th, 'renewal', ENDS_AT).title).toContain(
      'ต่ออายุ'
    );
  });
});

describe('every language', () => {
  const keys = Object.keys(EMAIL_CATALOGS['en-US']).filter((key) =>
    /^(trialEnding|renewal|reminder)\./.test(key)
  ) as Array<keyof (typeof EMAIL_CATALOGS)['en-US']>;

  it('has all thirteen texts, with the same placeholders', () => {
    expect(keys).toHaveLength(13);
    const placeholders = (text: string): string[] =>
      (text.match(/\{\w+\}/g) ?? []).sort();
    for (const language of EMAIL_LANGUAGES) {
      for (const key of keys) {
        const text = EMAIL_CATALOGS[language][key];
        expect(text).toBeTruthy();
        expect(placeholders(text)).toEqual(
          placeholders(EMAIL_CATALOGS['en-US'][key])
        );
        if (!language.startsWith('en')) {
          expect(text).not.toBe(EMAIL_CATALOGS['en-US'][key]);
        }
      }
    }
  });
});
