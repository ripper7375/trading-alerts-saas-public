/**
 * The agent dashboard (Remittance Agent M4c): the standing deadline warning, a confirm that needs
 * the bank check and carries an Idempotency-Key, and no confirm at all on a high-risk proof.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AgentDashboard } from '@/components/remittance/agent/dashboard';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
    language: 'en-US',
    formatDateTime: (value: string | number) =>
      `on ${new Date(value).toISOString()}`,
  }),
}));

const ticket = (reference: string, riskTier: string | null = null) => ({
  reference,
  status: 'UNDER_REVIEW',
  reserveState: 'HELD',
  currency: 'PHP',
  localAmount: '1130',
  uniqueCode: null,
  paymentExpiresAt: '2027-01-02T01:00:00.000Z',
  slaDeadlineAt: '2027-01-02T04:00:00.000Z',
  pendingClearingUntil: null,
  account: { bankOrWalletName: 'GCash', displayLabelMasked: '••••4567' },
  proof: {
    referenceId: `BANK-${reference}`,
    declaredPaidAt: '2027-01-02T00:30:00.000Z',
    isLateProof: false,
    isDuplicate: false,
    riskTier,
    editorSoftware: riskTier === 'HIGH',
    paidBeforeOrder: false,
    hasFile: true,
  },
});

const GOOD = 'RMT-PH-20270102-GOOD2345';
const RISKY = 'RMT-PH-20270102-RISK2345';
const calls: Array<{ url: string; init?: RequestInit }> = [];
let answers: Record<string, { status?: number; body?: unknown }>;

beforeEach(() => {
  calls.length = 0;
  answers = {
    'GET /api/remittance/agent/queue': {
      body: {
        tickets: [ticket(GOOD), ticket(RISKY, 'HIGH')],
        wallet: {
          lockedDepositUsdt: '0',
          availableFloatUsdt: '466',
          pendingReservedUsdt: '34',
          belowReplenishThreshold: false,
        },
      },
    },
    'GET /api/remittance/agent/availability': {
      body: {
        isOnline: true,
        acceptsOffHours: false,
        slaPaused: false,
        adminPaused: false,
        timezone: 'Asia/Manila',
        operatingHours: {},
        holidays: [],
        slaOperatingSeconds: 10_800,
      },
    },
    [`POST /api/remittance/agent/orders/${GOOD}/confirm`]: {
      body: { reference: GOOD, status: 'CONFIRMED' },
    },
  };
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const answer = answers[`${init?.method ?? 'GET'} ${url}`] ?? {
      status: 404,
      body: { code: 'NOT_FOUND' },
    };
    const status = answer.status ?? 200;
    return {
      ok: status < 300,
      status,
      json: async () => answer.body ?? {},
    } as Response;
  }) as unknown as typeof fetch;
  Object.defineProperty(global.crypto, 'randomUUID', {
    configurable: true,
    value: () => 'key-123',
  });
});

const card = (reference: string) =>
  within(screen.getByRole('heading', { name: reference }).closest('article')!);

it('warns about the deadline with the country’s hours', async () => {
  render(<AgentDashboard />);

  expect(await screen.findByText(/within 3 operating hours/)).toHaveTextContent(
    'new orders, with their Remittance Fees, go to other agents'
  );
});

it('confirms only after the bank check, with an Idempotency-Key', async () => {
  const user = userEvent.setup();
  render(<AgentDashboard />);
  await screen.findByRole('heading', { name: GOOD });
  const good = card(GOOD);
  const confirm = good.getByRole('button', { name: 'Confirm received' });

  expect(confirm).toBeDisabled();
  await user.click(good.getByRole('checkbox'));
  await user.click(confirm);

  await waitFor(() =>
    expect(screen.getByText(/customer now has PRO/)).toBeInTheDocument()
  );
  const sent = calls.find((call) => call.url.endsWith('/confirm'))!;
  expect(sent.init!.headers).toMatchObject({ 'Idempotency-Key': 'key-123' });
  expect(JSON.parse(sent.init!.body as string)).toEqual({ bankChecked: true });
});

it('offers no confirm on a high-risk proof', async () => {
  render(<AgentDashboard />);
  await screen.findByRole('heading', { name: RISKY });
  const risky = card(RISKY);

  expect(risky.getByText(/Do not confirm/)).toBeInTheDocument();
  expect(
    risky.queryByRole('button', { name: 'Confirm received' })
  ).not.toBeInTheDocument();
  expect(
    risky.getByRole('button', { name: 'Not received' })
  ).toBeInTheDocument();
});

it('says so when the account is not an agent', async () => {
  answers['GET /api/remittance/agent/queue'] = {
    status: 403,
    body: { code: 'REMITTANCE_AGENT_REQUIRED' },
  };

  render(<AgentDashboard />);

  expect(
    await screen.findByText(/not an active remittance agent/)
  ).toBeInTheDocument();
});
