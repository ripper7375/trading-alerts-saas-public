/**
 * @jest-environment node
 */
/**
 * UB-4d (order UB-4, section 5.4): the five e-mails a person gets about their suspension. None
 * states a reason, carries a note or a token; the only way back in is the sign-in page.
 */
import {
  EMAIL_LANGUAGES,
  type EmailLanguage,
} from '@/lib/email/i18n/languages';
import { resolveEmailLocale } from '@/lib/email/i18n';
import {
  buildAccountClosedEmail,
  buildAccountRestoredEmail,
  buildAccountSuspendedEmail,
  buildAppealKeptEmail,
  buildAppealReceivedEmail,
  type BuiltEmail,
} from '@/lib/email/i18n/templates';

const REF = 'BC-ABC123';
const SUPPORT = 'support@davintrade.app';

const ENV_URL = process.env['NEXTAUTH_URL'];
beforeEach(() => {
  process.env['NEXTAUTH_URL'] = 'https://app.example.test/';
});
afterAll(() => {
  process.env['NEXTAUTH_URL'] = ENV_URL;
});

type Builder = (
  locale: ReturnType<typeof resolveEmailLocale>,
  input: { name: string | null; caseRef: string }
) => BuiltEmail;

const EMAILS: Array<[string, Builder]> = [
  ['suspended', buildAccountSuspendedEmail],
  ['appeal received', buildAppealReceivedEmail],
  ['suspension kept', buildAppealKeptEmail],
  ['restored', buildAccountRestoredEmail],
  ['closed', buildAccountClosedEmail],
];

const build = (
  builder: Builder,
  language: EmailLanguage = 'en-US',
  name: string | null = 'Ada'
): BuiltEmail => builder({ language }, { name, caseRef: REF });

/** The links of an e-mail, in the order they appear. */
const links = (email: BuiltEmail): string[] =>
  [...email.html.matchAll(/href="([^"]*)"/g)].map(
    (match) => match[1] as string
  );

describe.each(EMAILS)('the %s e-mail', (_label, builder) => {
  it.each(EMAIL_LANGUAGES)('is complete in %s', (language) => {
    const email = build(builder, language);

    expect(email.html).toContain(`<html lang="${language}"`);
    expect(email.subject).not.toMatch(/\{\w+\}|\*\*/);
    expect(email.text).not.toMatch(/\{\w+\}|\*\*/);
    expect(email.text).toContain(REF);
  });

  it('links to nothing but the sign-in page and support, never with a token', () => {
    for (const link of links(build(builder))) {
      expect(['https://app.example.test/login', `mailto:${SUPPORT}`]).toContain(
        link
      );
    }
  });

  it('greets by name, escaped', () => {
    const email = build(builder, 'en-US', '<script>x</script>');

    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });
});

describe('the approved wording', () => {
  const english: Array<[Builder, string, string[]]> = [
    [
      buildAccountSuspendedEmail,
      'Your account is suspended - DavinTrade',
      [
        'Your account is suspended',
        'We suspended this account because of activity that may break our terms or put the service at risk.',
        'You can ask for a review: sign in on the page below.',
        `Reference: ${REF}`,
      ],
    ],
    [
      buildAppealReceivedEmail,
      'We received your appeal - DavinTrade',
      [
        'We received your appeal',
        'A person will review it. We aim to do this within 3 days.',
        `Reference: ${REF}`,
      ],
    ],
    [
      buildAppealKeptEmail,
      'We reviewed your appeal - DavinTrade',
      [
        'We reviewed your appeal',
        'The suspension stays. If you have questions, write to',
        `quote ${REF}.`,
      ],
    ],
    [
      buildAccountRestoredEmail,
      'Your access is restored - DavinTrade',
      [
        'Your access is restored',
        'We reviewed your account and restored access. Please sign in again.',
        `Reference: ${REF}`,
      ],
    ],
    [
      buildAccountClosedEmail,
      'Your account is closed - DavinTrade',
      [
        'Your account is closed',
        'After review we have permanently closed this account. If you believe this is a mistake, write to',
        `quote ${REF}.`,
      ],
    ],
  ];

  it.each(english)('%#: subject and sentences', (builder, subject, lines) => {
    const email = build(builder);

    expect(email.subject).toBe(subject);
    for (const line of lines) expect(email.text).toContain(line);
  });

  it('does not say why, nor offer a new password', () => {
    for (const [, builder] of EMAILS) {
      expect(build(builder).text).not.toMatch(
        /attack|password|fraud|abuse|evidence/i
      );
    }
  });
});

describe('where each e-mail leads', () => {
  it.each([
    [buildAccountSuspendedEmail, ['https://app.example.test/login']],
    [buildAccountRestoredEmail, ['https://app.example.test/login']],
    [buildAppealReceivedEmail, []],
    [buildAppealKeptEmail, [`mailto:${SUPPORT}`]],
    [buildAccountClosedEmail, [`mailto:${SUPPORT}`]],
  ])('%#', (builder, expected) => {
    expect(links(build(builder))).toEqual(expected);
  });

  it('falls back to the site, not to localhost, without NEXTAUTH_URL', () => {
    delete process.env['NEXTAUTH_URL'];

    expect(links(build(buildAccountSuspendedEmail))).toEqual([
      'https://davintrade.app/login',
    ]);
  });
});

describe('in Thai', () => {
  const thai = resolveEmailLocale({ language: 'th', timezone: 'Asia/Bangkok' });

  it.each(EMAILS)('the %s e-mail is written in Thai', (_label, builder) => {
    const email = builder(thai, { name: null, caseRef: REF });

    expect(email.subject).toMatch(/[฀-๿]/);
    expect(email.text).toMatch(/[฀-๿]/);
    expect(email.text).not.toMatch(/We |Your |Reference:/);
  });
});
