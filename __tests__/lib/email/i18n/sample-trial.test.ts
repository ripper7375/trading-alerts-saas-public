/**
 * @jest-environment node
 */
/**
 * Free sample redemption (M3): the welcome mail, the 72 h / 24 h reminder and
 * its in-app notice. A sample is a code turned into free days, so the copy has
 * rules the LINE-trial reminder does not: no price, no code, no bank transfer,
 * no bonus month, and no word about free days moving onto a card plan.
 */
import { EMAIL_CATALOGS } from '@/lib/email/i18n/catalog';
import {
  EMAIL_LANGUAGES,
  type EmailLanguage,
} from '@/lib/email/i18n/languages';
import { resolveEmailLocale } from '@/lib/email/i18n';
import {
  buildSampleTrialEndingNotice,
  buildSampleTrialEndingReminderEmail,
  buildSampleTrialStartedEmail,
  type BuiltEmail,
} from '@/lib/email/i18n/templates';

const ENDS_AT = new Date('2026-12-30T03:30:00.000Z');
const en = resolveEmailLocale({});
const th = resolveEmailLocale({ language: 'th', timezone: 'Asia/Bangkok' });

// Set before the describe bodies build their e-mails.
const ENV_URL = process.env['NEXTAUTH_URL'];
process.env['NEXTAUTH_URL'] = 'https://app.example.test';
afterAll(() => {
  process.env['NEXTAUTH_URL'] = ENV_URL;
});

const started = (language: EmailLanguage): BuiltEmail =>
  buildSampleTrialStartedEmail(
    { language },
    { name: 'Ann', expiresAt: ENDS_AT, days: 7 }
  );
const ending = (language: EmailLanguage): BuiltEmail =>
  buildSampleTrialEndingReminderEmail(
    { language },
    { name: 'Ann', endsAt: ENDS_AT }
  );

/** Money, bank transfer, bonus month and carry-over wording, in English. */
const FORBIDDEN_ENGLISH = [
  /\$\s?\d/,
  /฿|\bTHB\b|\bUSD\b/,
  /bank transfer/i,
  /PromptPay/i,
  /extra month|month free|bonus/i,
  /carr(y|ied|ies)/i,
  /first charge|billing starts|added to your (plan|subscription)/i,
  /FREE-[A-Z]/,
];

describe.each([
  ['the welcome mail', started],
  ['the ending reminder', ending],
])('%s', (_label, build) => {
  it('links to the redeem page first and to the plans, never to the transfer page', () => {
    const email = build('en-US');
    expect(email.html).toContain('href="https://app.example.test/redeem"');
    expect(email.html).toContain('href="https://app.example.test/pricing"');
    expect(email.html.indexOf('/redeem"')).toBeLessThan(
      email.html.indexOf('/pricing"')
    );
    expect(email.html).not.toContain('/checkout/');
    expect(email.text).toContain('https://app.example.test/redeem');
  });

  it('says how to keep PRO and that doing nothing costs nothing', () => {
    const { text } = build('en-US');
    expect(text).toContain(
      'redeem a PRO pass from your reseller, or choose a plan'
    );
    expect(text).toContain('Nothing is charged');
  });

  it('has no price, code, transfer, bonus or carry-over wording', () => {
    const email = build('en-US');
    for (const forbidden of FORBIDDEN_ENGLISH) {
      expect(`${email.subject}\n${email.text}`).not.toMatch(forbidden);
    }
  });

  it.each(EMAIL_LANGUAGES)('is complete in %s', (language) => {
    const email = build(language);
    expect(email.html).toContain(`<html lang="${language}"`);
    expect(email.subject).not.toMatch(/\{\w+\}|\*\*/);
    expect(email.text).not.toMatch(/\{\w+\}|\*\*|PromptPay|\$\s?\d/);
    expect(email.html).not.toContain('/checkout/');
  });
});

describe('the welcome mail', () => {
  it('names the free days, the end date and time and what PRO unlocks', () => {
    const email = started('en-US');
    expect(email.subject).toBe('Your free PRO sample has started');
    expect(email.text).toContain('Days of free PRO: 7.');
    expect(email.text).toMatch(/ends on: .*2026.*\d:30/);
    expect(email.text).toContain('100 Price Alerts');
    expect(email.text).toContain('Multi-Timeframe Visualization');
  });

  it('is written in Thai for a Thai reader, in Thai time', () => {
    const thai = buildSampleTrialStartedEmail(th, {
      name: null,
      expiresAt: ENDS_AT,
      days: 7,
    });
    expect(thai.subject).toContain('PRO ฟรี');
    expect(thai.text).toContain('10:30');
  });

  it('escapes the name', () => {
    const evil = buildSampleTrialStartedEmail(en, {
      name: '<script>x</script>',
      expiresAt: ENDS_AT,
      days: 7,
    });
    expect(evil.html).not.toContain('<script>');
  });
});

describe('the ending reminder', () => {
  it('says when the sample ends, in the subject and the body', () => {
    const email = ending('en-US');
    expect(email.subject).toMatch(/^Your free PRO sample ends on .*2026/);
    expect(email.text).toContain('Your free PRO sample ends on');
  });

  it('escapes the name', () => {
    const evil = buildSampleTrialEndingReminderEmail(en, {
      name: '<script>x</script>',
      endsAt: ENDS_AT,
    });
    expect(evil.html).not.toContain('<script>');
  });
});

describe('the in-app notice', () => {
  it('has a title, a body with the date and a link to the redeem page', () => {
    const notice = buildSampleTrialEndingNotice(en, ENDS_AT);
    expect(notice.title).toBe('Your free PRO sample is ending soon');
    expect(notice.body).toContain('2026');
    expect(notice.body).toContain('Redeem a PRO pass');
    expect(notice.link).toBe('/redeem');
  });

  it.each(EMAIL_LANGUAGES)('is filled in %s', (language) => {
    const notice = buildSampleTrialEndingNotice({ language }, ENDS_AT);
    expect(`${notice.title} ${notice.body}`).not.toMatch(
      /\{\w+\}|\*\*|PromptPay/
    );
    expect(notice.link).toBe('/redeem');
  });
});

describe('every language', () => {
  const keys = Object.keys(EMAIL_CATALOGS['en-US']).filter((key) =>
    /^sample(Started|Ending)?\./.test(key)
  ) as Array<keyof (typeof EMAIL_CATALOGS)['en-US']>;

  it('has all eleven texts, none naming PromptPay or a price', () => {
    expect(keys).toHaveLength(11);
    for (const language of EMAIL_LANGUAGES) {
      for (const key of keys) {
        const text = EMAIL_CATALOGS[language][key];
        expect(text).toBeTruthy();
        expect(text).not.toMatch(/PromptPay|\$\s?\d|฿/);
        if (!language.startsWith('en')) {
          expect(text).not.toBe(EMAIL_CATALOGS['en-US'][key]);
        }
      }
    }
  });
});

/**
 * Each language's own words for a bank transfer, the bonus month and days that
 * carry over, taken from the texts that do say those things. A sample text must
 * use none of them, in any language.
 */
const WORDS: Record<
  EmailLanguage,
  { transfer: string[]; bonus: string; carried: string }
> = {
  'en-US': {
    transfer: ['bank transfer'],
    bonus: 'extra month',
    carried: 'carried over',
  },
  'en-GB': {
    transfer: ['bank transfer'],
    bonus: 'extra month',
    carried: 'carried over',
  },
  es: {
    transfer: ['transferencia'],
    bonus: 'mes adicional',
    carried: 'trasladados',
  },
  de: {
    transfer: ['Banküberweisung', 'überweis'],
    bonus: 'zusätzlich gratis',
    carried: 'Übertragene',
  },
  pt: {
    transfer: ['transferência'],
    bonus: 'mês extra',
    carried: 'Dias transferidos',
  },
  'pt-BR': {
    transfer: ['transferência'],
    bonus: 'mês extra',
    carried: 'Dias transferidos',
  },
  it: { transfer: ['bonifico'], bonus: 'mese in più', carried: 'riportati' },
  ja: { transfer: ['銀行振込'], bonus: '1か月分', carried: '引き継がれ' },
  ar: {
    transfer: ['تحويل مصرفي'],
    bonus: 'شهر إضافي',
    carried: 'المُرحَّلة',
  },
  fr: {
    transfer: ['virement'],
    bonus: 'mois supplémentaire',
    carried: 'reportés',
  },
  ko: { transfer: ['계좌 이체'], bonus: '한 달을 무료', carried: '이월' },
  zh: { transfer: ['转账'], bonus: '免费获得一个月', carried: '顺延' },
  'zh-TW': { transfer: ['轉帳'], bonus: '免費獲得一個月', carried: '順延' },
  ur: {
    transfer: ['بینک ٹرانسفر'],
    bonus: 'اضافی مہینہ',
    carried: 'منتقل شدہ',
  },
  hi: {
    transfer: ['बैंक ट्रांसफ़र'],
    bonus: 'महीना अतिरिक्त',
    carried: 'आगे बढ़ाए',
  },
  vi: {
    transfer: ['chuyển khoản'],
    bonus: 'thêm một tháng',
    carried: 'được chuyển sang',
  },
  id: {
    transfer: ['transfer bank'],
    bonus: 'bulan gratis',
    carried: 'Hari yang dibawa',
  },
  th: {
    transfer: ['โอนเงิน', 'พร้อมเพย์'],
    bonus: 'เพิ่มฟรี',
    carried: 'ยกยอด',
  },
  tr: {
    transfer: ['havale'],
    bonus: 'bir ay ücretsiz',
    carried: 'Aktarılan',
  },
  'ms-MY': {
    transfer: ['pindahan bank'],
    bonus: 'bulan tambahan',
    carried: 'dibawa ke hadapan',
  },
};

/** Whole texts about transfer, bonus or carried days, without placeholders. */
const OTHER_MAIL_KEYS = [
  'trialEnding.pay',
  'trialEnding.bonus',
  'trialEnding.notice',
  'renewal.pay',
  'renewal.notice',
  'reminder.payLink',
  'subscription.carried',
] as const;

/**
 * The sentences of a text that can be recognised elsewhere: whole, long enough,
 * and without a placeholder. What is left around a date ("ends on …") is common
 * to every trial text and says nothing about money or carried days.
 */
const sentences = (text: string): string[] =>
  text
    .replace(/\*\*/g, '')
    .split(/(?<=[.。।۔])\s*/u)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length >= 12 && !part.includes('{'));

describe.each(EMAIL_LANGUAGES)('the sample texts in %s', (language) => {
  const catalog = EMAIL_CATALOGS[language];
  const own = Object.entries(catalog)
    .filter(([key]) => /^sample(Started|Ending)?\./.test(key))
    .map(([, text]) => text);
  const everything = (): string => {
    const notice = buildSampleTrialEndingNotice({ language }, ENDS_AT);
    return [
      ...own,
      started(language).subject,
      started(language).text,
      ending(language).subject,
      ending(language).text,
      notice.title,
      notice.body,
    ]
      .join('\n')
      .toLowerCase();
  };
  const { transfer, bonus, carried } = WORDS[language];

  // Guards the table itself: a word nobody uses would test nothing.
  it('checks for words this language really uses', () => {
    const transferTexts =
      `${catalog['trialEnding.pay']} ${catalog['trialEnding.bonus']}`.toLowerCase();
    for (const word of transfer) {
      expect(transferTexts).toContain(word.toLowerCase());
    }
    expect(catalog['trialEnding.bonus'].toLowerCase()).toContain(
      bonus.toLowerCase()
    );
    expect(catalog['subscription.carried'].toLowerCase()).toContain(
      carried.toLowerCase()
    );
  });

  it('use no word for a transfer, a bonus month or carried days', () => {
    const text = everything();
    for (const word of [...transfer, bonus, carried, 'PromptPay']) {
      expect(text).not.toContain(word.toLowerCase());
    }
  });

  it('reuse no sentence of the transfer, renewal or carried-days texts', () => {
    const text = everything();
    for (const key of OTHER_MAIL_KEYS) {
      for (const sentence of sentences(catalog[key])) {
        expect(text).not.toContain(sentence);
      }
    }
  });
});

describe('German', () => {
  const informal =
    /(?<!\p{L})(du|dich|dir|dein\p{L}{0,2}|löse|wähle|bezahle|verlängere)(?!\p{L})/iu;

  it('addresses the reader as "Sie" in every e-mail text', () => {
    const wrong = Object.entries(EMAIL_CATALOGS.de)
      .filter(([, text]) => informal.test(text))
      .map(([key]) => key);
    expect(wrong).toEqual([]);
  });
});
