/**
 * The operator is e-mailed when a country's sales near its VAT threshold, so
 * nobody has to watch the dashboard.
 */

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    $queryRawUnsafe: jest.fn(),
    systemConfig: { findUnique: jest.fn(), upsert: jest.fn() },
  },
}));
jest.mock('@/lib/email/email', () => ({ sendEmail: jest.fn() }));
jest.mock('@/lib/fx/usd-rates', () => ({
  getUsdRateTable: jest.fn(() =>
    Promise.resolve({ provider: 'currencybeacon', rates: { THB: 34, MYR: 4 } })
  ),
}));
jest.mock('@/lib/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

import {
  planThresholdAlerts,
  runThresholdAlert,
} from '@/lib/admin/analytics/threshold-alerts';
import { JURISDICTIONS } from '@/lib/admin/analytics/jurisdictions';
import { prisma } from '@/lib/db/prisma';
import { sendEmail } from '@/lib/email/email';

const query = prisma.$queryRawUnsafe as unknown as jest.Mock;
const findState = prisma.systemConfig.findUnique as unknown as jest.Mock;
const saveState = prisma.systemConfig.upsert as unknown as jest.Mock;
const send = sendEmail as unknown as jest.Mock;

// Thailand: THB 1,800,000 at 33.11 THB per USD is about USD 54,364.
const TH_30_PCT = 16_000;
const TH_62_PCT = 34_000;
const TH_85_PCT = 46_500;

// USD sales as the threshold sees them, at each country's fixed rate.
const sales = (entries: Record<string, number>) =>
  new Map(
    Object.entries(entries).map(([iso, usd]) => {
      const rate =
        JURISDICTIONS.find((j) => j.iso === iso)?.approxUsdFxRate ?? 1;
      return [
        iso,
        { usd, local: usd * rate, rate, rateSource: 'fixed' as const },
      ];
    })
  );

const row = (iso: string, usd: number) => ({
  jurisdiction_iso: iso,
  currency: 'USD',
  amount_usd: usd,
  amount_local: null,
});

describe('planThresholdAlerts', () => {
  it('stays quiet below 60 percent', () => {
    const plan = planThresholdAlerts(sales({ TH: TH_30_PCT }), {});

    expect(plan.alerts).toEqual([]);
    expect(plan.next).toEqual({});
  });

  it('warns when a country first passes 60 percent', () => {
    const plan = planThresholdAlerts(sales({ TH: TH_62_PCT }), {});

    expect(plan.alerts).toHaveLength(1);
    expect(plan.alerts[0]).toMatchObject({
      iso: 'TH',
      level: 'LEVEL_1_WARN',
      threshold: 1_800_000,
      currency: 'THB',
    });
    expect(plan.alerts[0]!.utilizationPct).toBeGreaterThan(60);
    expect(plan.next).toEqual({ TH: 'LEVEL_1_WARN' });
  });

  it('watches Malaysia', () => {
    // RM 500,000 is about USD 120,900.
    const plan = planThresholdAlerts(sales({ MY: 75_000 }), {});

    expect(plan.alerts.map((a) => [a.iso, a.level, a.currency])).toEqual([
      ['MY', 'LEVEL_1_WARN', 'MYR'],
    ]);
  });

  it('says each level once', () => {
    const plan = planThresholdAlerts(sales({ TH: TH_62_PCT }), {
      TH: 'LEVEL_1_WARN',
    });

    expect(plan.alerts).toEqual([]);
  });

  it('speaks again when the level rises', () => {
    const plan = planThresholdAlerts(sales({ TH: TH_85_PCT }), {
      TH: 'LEVEL_1_WARN',
    });

    expect(plan.alerts.map((a) => a.level)).toEqual(['LEVEL_2_ACTION']);
    expect(plan.next).toEqual({ TH: 'LEVEL_2_ACTION' });
  });

  it('does not repeat a level that sales dipped under and regained', () => {
    const dipped = planThresholdAlerts(sales({ TH: TH_62_PCT }), {
      TH: 'LEVEL_2_ACTION',
    });
    const regained = planThresholdAlerts(sales({ TH: TH_85_PCT }), dipped.next);

    expect(dipped.alerts).toEqual([]);
    expect(regained.alerts).toEqual([]);
  });

  it('starts over once sales fall back under 60 percent', () => {
    const plan = planThresholdAlerts(sales({ TH: TH_30_PCT }), {
      TH: 'LEVEL_2_ACTION',
    });

    expect(plan.next).toEqual({});
  });

  it('reports the first sale where there is no threshold', () => {
    expect(planThresholdAlerts(sales({}), {}).alerts).toEqual([]);

    const plan = planThresholdAlerts(sales({ EU: 80 }), {});

    expect(plan.alerts.map((a) => [a.iso, a.level])).toEqual([
      ['EU', 'ACTIVE_COLLECTING'],
    ]);
  });

  it('never reports a place without such a tax, or the uncounted rest', () => {
    const plan = planThresholdAlerts(
      sales({ HK: 1_000_000, OTHERS: 1_000_000 }),
      {}
    );

    expect(plan.alerts).toEqual([]);
  });
});

describe('runThresholdAlert', () => {
  const env = { ADMIN_NOTIFY_EMAIL: 'operator@example.test' };

  beforeEach(() => {
    jest.clearAllMocks();
    query.mockResolvedValue([row('TH', TH_62_PCT)]);
    findState.mockResolvedValue(null);
    saveState.mockResolvedValue({});
    send.mockResolvedValue({ success: true });
  });

  it('does nothing without an address to write to', async () => {
    await expect(runThresholdAlert({})).resolves.toEqual({
      status: 'NOT_CONFIGURED',
    });
    expect(send).not.toHaveBeenCalled();
    expect(saveState).not.toHaveBeenCalled();
  });

  it('mails the operator and remembers what it said', async () => {
    await expect(runThresholdAlert(env)).resolves.toEqual({
      status: 'SENT',
      countries: ['TH'],
    });

    const [to, subject, html] = send.mock.calls[0]!;
    expect(to).toBe('operator@example.test');
    expect(subject).toContain('Thailand');
    expect(html).toContain('1,800,000');
    expect(saveState.mock.calls[0]![0].update.value).toBe(
      JSON.stringify({ TH: 'LEVEL_1_WARN' })
    );
  });

  it('says which rate it converted at', async () => {
    await runThresholdAlert(env);

    expect(send.mock.calls[0]![2]).toContain(
      '1 USD = 34 THB, live rate, plus 5%'
    );
  });

  it('reminds that transfers cannot add VAT yet, for Thailand only', async () => {
    await runThresholdAlert(env);
    expect(send.mock.calls[0]![2]).toContain('PromptPay');

    send.mockClear();
    query.mockResolvedValue([row('MY', 75_000)]);
    await runThresholdAlert(env);
    expect(send.mock.calls[0]![2]).not.toContain('PromptPay');
  });

  it('keeps nothing when the mail is not accepted, so it is retried', async () => {
    send.mockResolvedValue({ success: false, error: 'down' });

    await expect(runThresholdAlert(env)).resolves.toEqual({
      status: 'SEND_FAILED',
    });
    expect(saveState).not.toHaveBeenCalled();
  });

  it('sends nothing when there is nothing new', async () => {
    findState.mockResolvedValue({
      value: JSON.stringify({ TH: 'LEVEL_1_WARN' }),
    });

    await expect(runThresholdAlert(env)).resolves.toEqual({
      status: 'NOTHING_NEW',
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('treats an unreadable record as nothing said yet', async () => {
    findState.mockResolvedValue({ value: 'not json' });

    await expect(runThresholdAlert(env)).resolves.toMatchObject({
      status: 'SENT',
    });
  });
});
