/**
 * @jest-environment node
 */
/** Remittance Agent e-mails (M2b): what each prints, links to and never says. */
import { resolveEmailLocale } from '@/lib/email/i18n';
import { EMAIL_LANGUAGES } from '@/lib/email/i18n/languages';
import {
  buildRemittanceAccessRevokedEmail,
  buildRemittanceAdminUrgentEmail,
  buildRemittanceAgentAutoPausedEmail,
  buildRemittanceAgentNewProofEmail,
  buildRemittanceAgentSlaWarningEmail,
  buildRemittanceOrderConfirmedEmail,
  buildRemittanceProvisionalNoticeEmail,
  buildRemittanceRenewalReminderEmail,
} from '@/lib/email/i18n/templates';

const REFERENCE = 'RMT-PH-20270102-7K3QZ9';
const WHEN = new Date('2027-01-15T08:30:00.000Z');
const en = resolveEmailLocale({});

const ENV_URL = process.env['NEXTAUTH_URL'];
process.env['NEXTAUTH_URL'] = 'https://app.example.test';
afterAll(() => {
  process.env['NEXTAUTH_URL'] = ENV_URL;
});

const pass = { priceUsd: 20, durationDays: 30, expiresAt: WHEN };
const order = { name: 'Ann', reference: REFERENCE };

const builders = {
  confirmed: (locale: typeof en) =>
    buildRemittanceOrderConfirmedEmail(locale, { ...order, ...pass }),
  renewal: (locale: typeof en) =>
    buildRemittanceRenewalReminderEmail(locale, { name: 'Ann', ...pass }),
  provisional: (locale: typeof en) =>
    buildRemittanceProvisionalNoticeEmail(locale, {
      ...order,
      provisionalUntil: WHEN,
    }),
  revoked: (locale: typeof en) =>
    buildRemittanceAccessRevokedEmail(locale, order),
  newProof: (locale: typeof en) =>
    buildRemittanceAgentNewProofEmail(locale, {
      ...order,
      slaDeadlineAt: WHEN,
    }),
  slaReminder: (locale: typeof en) =>
    buildRemittanceAgentSlaWarningEmail(locale, {
      ...order,
      slaDeadlineAt: WHEN,
      final: false,
    }),
  slaFinal: (locale: typeof en) =>
    buildRemittanceAgentSlaWarningEmail(locale, {
      ...order,
      slaDeadlineAt: WHEN,
      final: true,
    }),
  paused: (locale: typeof en) =>
    buildRemittanceAgentAutoPausedEmail(locale, order),
  admin: (locale: typeof en) => buildRemittanceAdminUrgentEmail(locale, order),
};

describe.each([...EMAIL_LANGUAGES])('remittance e-mails in %s', (language) => {
  const locale = resolveEmailLocale({ language });

  it('fill every placeholder', () => {
    for (const build of Object.values(builders)) {
      const email = build(locale);
      expect(email.subject).not.toMatch(/[{}]|\*\*/);
      expect(email.text).not.toMatch(/\{\w+\}|\*\*/);
    }
  });
});

describe('remittance e-mails', () => {
  it.each([
    ['confirmed', '/settings/billing'],
    ['renewal', '/pay/local'],
    ['newProof', '/remittance/agent'],
    ['slaFinal', '/remittance/agent'],
    ['paused', '/remittance/agent'],
    ['admin', '/admin/remittance'],
  ] as const)('%s links to %s', (name, path) => {
    expect(builders[name](en).html).toContain(
      `href="https://app.example.test${path}"`
    );
  });

  it('prints the retail price on the confirmation and the reminder only', () => {
    const priced = Object.entries(builders)
      .filter(([, build]) => build(en).text.includes('$'))
      .map(([name]) => name);
    expect(priced).toEqual(['confirmed', 'renewal']);
    expect(builders.confirmed(en).text).toContain('$20.00');
  });

  it('warns of the lost Remittance Fee in the last warning and the pause, with no figure', () => {
    expect(builders.slaFinal(en).text).toContain('Remittance Fee');
    expect(builders.slaFinal(en).text).toContain('paused automatically');
    expect(builders.paused(en).text).toContain('Remittance Fees');
    expect(builders.slaReminder(en).text).not.toContain('Remittance Fee');
    for (const name of ['slaFinal', 'paused'] as const) {
      expect(builders[name](en).text).not.toContain('%');
    }
  });

  it("states the deadline in the agent's own timezone, with its name", () => {
    const manila = resolveEmailLocale({ timezone: 'Asia/Manila' });
    expect(builders.newProof(manila).text).toMatch(/04:30 PM GMT\+8/);
  });

  it('leaves the reference line out of a pause that has none', () => {
    const email = buildRemittanceAgentAutoPausedEmail(en, {
      name: 'Ann',
      reference: null,
    });
    expect(email.text).not.toContain('Reference');
  });

  it('escapes the name', () => {
    const email = buildRemittanceAdminUrgentEmail(en, {
      name: '<script>x</script>',
      reference: REFERENCE,
    });
    expect(email.html).not.toContain('<script>');
  });
});
