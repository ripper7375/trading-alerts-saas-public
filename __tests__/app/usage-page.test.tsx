/**
 * Usage Meter page (`/usage`) — every figure comes from real data
 *
 * Product rule: nothing invented is shown to a signed-in user. A PRO user sees
 * the alert count counted in the database and the AI token counter read from
 * Redis; a FREE user sees a notice and an upgrade button instead of the meters.
 * `/dashboard` is only a redirect to the workspace of the user's plan.
 */

import { render, screen } from '@testing-library/react';

const mockGetSession = jest.fn();
const mockAlertCount = jest.fn();
const mockTokenUsage = jest.fn();
const mockRedirect = jest.fn((_url: string) => {
  throw new Error('NEXT_REDIRECT');
});

// no SystemConfig rows here: the built-in trial length and alert limit apply
jest.mock('@/lib/billing/plan-terms', () => ({
  getPlanTerms: jest.fn(async () => ({ trialDays: 7, maxAlerts: 100 })),
}));
jest.mock('@/lib/auth/session', () => ({
  getSession: () => mockGetSession(),
}));

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    alert: {
      count: () => mockAlertCount(),
    },
  },
}));

jest.mock('@/lib/rate-limit', () => ({
  getAiTokenUsage: () => mockTokenUsage(),
}));

jest.mock('@/lib/i18n/server-locale', () => ({
  getServerLanguage: async () => 'en-US',
}));

jest.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}));

// The countdown read and its client component have their own suites; the page
// only decides whether to show the block and with which words.
const mockCountdownEnabled = jest.fn();
const mockReadCountdown = jest.fn();
const mockPushEnabled = jest.fn();
jest.mock('@/lib/billing/pro-countdown/read', () => ({
  isProCountdownEnabled: () => mockCountdownEnabled(),
  isProCountdownPushEnabled: () => mockPushEnabled(),
  readProCountdownSnapshot: (...args: unknown[]) => mockReadCountdown(...args),
}));

jest.mock('@/components/usage/pro-plan-countdown', () => ({
  ProPlanCountdown: ({
    initialSnapshot,
    labels,
    push,
  }: {
    initialSnapshot: { endsAt: string };
    labels: { title: string };
    push?: boolean;
  }) => (
    <div
      data-testid="pro-countdown-stub"
      data-ends-at={initialSnapshot.endsAt}
      data-push={String(push)}
    >
      {labels.title}
    </div>
  ),
}));

const mockReadTopUps = jest.fn();
jest.mock('@/lib/billing/pro-countdown/top-ups', () => ({
  readTopUps: (...args: unknown[]) => mockReadTopUps(...args),
}));

jest.mock('@/components/usage/top-up-history', () => ({
  TopUpHistory: ({
    rows,
    labels,
  }: {
    rows: Array<Record<string, unknown>>;
    labels: { title: string; note: string };
  }) => (
    <div
      data-testid="top-up-stub"
      data-note={labels.note}
      data-last4s={rows.map((row) => row['codeLast4']).join(',')}
      data-keys={rows[0] ? Object.keys(rows[0]).join() : ''}
    >
      {labels.title}
    </div>
  ),
}));

const TOP_UP_ROWS = [
  { redeemedAt: '2026-12-21T07:03:00.000Z', dayCount: 30, codeLast4: '7K3Q' },
  { redeemedAt: '2026-11-21T02:41:00.000Z', dayCount: 30, codeLast4: '9XPD' },
];

const NONE_SNAPSHOT = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'NONE',
  endsAt: null,
  expiringAt: null,
  accessEndsAt: null,
};

const ACTIVE_SNAPSHOT = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'ACTIVE',
  endsAt: '2027-04-08T18:00:00.000Z',
  expiringAt: '2027-04-05T18:00:00.000Z',
  accessEndsAt: '2027-04-08T18:50:00.000Z',
};

// The header is a client widget with its own suite; it holds no figure of this page.
jest.mock('@/components/layout/app-header', () => ({
  __esModule: true,
  default: ({ title }: { title?: string }) => <h1>{title}</h1>,
}));

import DashboardRedirectPage from '@/app/dashboard/page';
import UsagePage from '@/app/usage/page';

async function renderUsage(tier: 'FREE' | 'PRO'): Promise<void> {
  mockGetSession.mockResolvedValue({
    user: { id: 'user-1', name: 'Test Trader', tier },
  });
  render(await UsagePage());
}

describe('UsagePage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAlertCount.mockResolvedValue(7);
    mockTokenUsage.mockResolvedValue(12_345);
    mockCountdownEnabled.mockReturnValue(true);
    mockPushEnabled.mockReturnValue(true);
    mockReadCountdown.mockResolvedValue(NONE_SNAPSHOT);
    mockReadTopUps.mockResolvedValue([]);
  });

  it('shows the remaining-time block under the token card for a Reseller-code plan', async () => {
    mockReadCountdown.mockResolvedValue(ACTIVE_SNAPSHOT);

    await renderUsage('PRO');

    const block = screen.getByTestId('pro-countdown-stub');
    expect(block).toHaveTextContent('Remaining Time on PRO Plan');
    expect(block).toHaveAttribute('data-ends-at', '2027-04-08T18:00:00.000Z');
    expect(mockReadCountdown).toHaveBeenCalledWith('user-1');
    expect(
      screen
        .getByText('Monthly LLM Token Quota')
        .compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('turns the push on for the meter when the push switch is on', async () => {
    mockReadCountdown.mockResolvedValue(ACTIVE_SNAPSHOT);

    await renderUsage('PRO');

    expect(screen.getByTestId('pro-countdown-stub')).toHaveAttribute(
      'data-push',
      'true'
    );
  });

  it('turns the push off for the meter when the push switch is off', async () => {
    mockReadCountdown.mockResolvedValue(ACTIVE_SNAPSHOT);
    mockPushEnabled.mockReturnValue(false);

    await renderUsage('PRO');

    expect(screen.getByTestId('pro-countdown-stub')).toHaveAttribute(
      'data-push',
      'false'
    );
  });

  it('shows no remaining-time block for a PRO user who is not on a Reseller-code plan', async () => {
    await renderUsage('PRO');

    expect(screen.queryByTestId('pro-countdown-stub')).not.toBeInTheDocument();
    expect(screen.getByText('Active Alerts')).toBeInTheDocument();
    expect(screen.getByText('Monthly LLM Token Quota')).toBeInTheDocument();
  });

  it('still renders both meters when the countdown read fails', async () => {
    mockReadCountdown.mockRejectedValue(new Error('db down'));

    await renderUsage('PRO');

    expect(screen.queryByTestId('pro-countdown-stub')).not.toBeInTheDocument();
    expect(screen.getByText('Active Alerts')).toBeInTheDocument();
    expect(screen.getByText('Monthly LLM Token Quota')).toBeInTheDocument();
  });

  it('does not read the countdown when the kill switch is off', async () => {
    mockCountdownEnabled.mockReturnValue(false);
    mockReadCountdown.mockResolvedValue(ACTIVE_SNAPSHOT);

    await renderUsage('PRO');

    expect(mockReadCountdown).not.toHaveBeenCalled();
    expect(mockReadTopUps).not.toHaveBeenCalled();
    expect(screen.queryByTestId('pro-countdown-stub')).not.toBeInTheDocument();
  });

  it('shows the top-up history under the meter for a Reseller-code plan', async () => {
    mockReadCountdown.mockResolvedValue(ACTIVE_SNAPSHOT);
    mockReadTopUps.mockResolvedValue(TOP_UP_ROWS);

    await renderUsage('PRO');

    const history = screen.getByTestId('top-up-stub');
    expect(history).toHaveTextContent('Top-up history');
    expect(history).toHaveAttribute('data-last4s', '7K3Q,9XPD');
    expect(history).toHaveAttribute(
      'data-keys',
      'redeemedAt,dayCount,codeLast4'
    );
    expect(mockReadTopUps).toHaveBeenCalledWith('user-1');
    expect(
      screen
        .getByTestId('pro-countdown-stub')
        .compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('explains the history as redeemed codes, not only Reseller codes', async () => {
    mockCountdownEnabled.mockReturnValue(true);
    mockReadCountdown.mockResolvedValue(ACTIVE_SNAPSHOT);
    mockReadTopUps.mockResolvedValue(TOP_UP_ROWS);
    await renderUsage('PRO');

    expect(screen.getByTestId('top-up-stub')).toHaveAttribute(
      'data-note',
      'Each row is a code you redeemed. Its days were added to your PRO end date.'
    );
  });

  it('shows an empty history for a code plan with no rows', async () => {
    mockReadCountdown.mockResolvedValue(ACTIVE_SNAPSHOT);

    await renderUsage('PRO');

    expect(screen.getByTestId('top-up-stub')).toHaveAttribute(
      'data-last4s',
      ''
    );
  });

  it('shows no history for a PRO user who is not on a Reseller-code plan', async () => {
    mockReadTopUps.mockResolvedValue(TOP_UP_ROWS);

    await renderUsage('PRO');

    expect(screen.queryByTestId('top-up-stub')).not.toBeInTheDocument();
  });

  it('still renders the meter when the history read fails', async () => {
    mockReadCountdown.mockResolvedValue(ACTIVE_SNAPSHOT);
    mockReadTopUps.mockRejectedValue(new Error('db down'));

    await renderUsage('PRO');

    expect(screen.getByTestId('pro-countdown-stub')).toBeInTheDocument();
    expect(screen.queryByTestId('top-up-stub')).not.toBeInTheDocument();
    expect(screen.getByText('Active Alerts')).toBeInTheDocument();
    expect(screen.getByText('Monthly LLM Token Quota')).toBeInTheDocument();
  });

  it('is titled Usage Meter and drops the old overview sections', async () => {
    await renderUsage('PRO');

    expect(
      screen.getByRole('heading', { name: 'Usage Meter' })
    ).toBeInTheDocument();
    for (const gone of [
      'Quick Start Tips',
      'Recent Alerts',
      'Launch AI Analyst Workbench',
      'Symbol',
      'Timeframes',
      'Max Alerts',
    ]) {
      expect(screen.queryByText(gone)).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/Welcome back/)).not.toBeInTheDocument();
  });

  it('shows a PRO user the active alert usage counted in the database', async () => {
    await renderUsage('PRO');

    expect(screen.getByText('Active Alerts')).toBeInTheDocument();
    expect(screen.getByText('7/100')).toBeInTheDocument();
  });

  it('shows a PRO user the month’s AI tokens against the 500,000 quota', async () => {
    await renderUsage('PRO');

    expect(screen.getByText('Monthly LLM Token Quota')).toBeInTheDocument();
    expect(screen.getByText('Tokens used')).toBeInTheDocument();
    expect(screen.getAllByText('12,345 / 500,000').length).toBeGreaterThan(0);
  });

  it('shows no token figure when the counter cannot be read', async () => {
    mockTokenUsage.mockResolvedValue(null);

    await renderUsage('PRO');

    expect(screen.getByText('Monthly LLM Token Quota')).toBeInTheDocument();
    expect(screen.queryByText(/ \/ 500,000/)).not.toBeInTheDocument();
  });

  it('shows a FREE user the notice and an upgrade button, and no meter', async () => {
    await renderUsage('FREE');

    expect(screen.getByTestId('usage-free-notice')).toHaveTextContent(
      'Usage Meter is not available for the FREE plan. Please upgrade to the PRO plan.'
    );
    expect(
      screen.getByRole('link', { name: /Upgrade to PRO plan/ })
    ).toHaveAttribute('href', '/pricing');
    expect(screen.queryByText('Active Alerts')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Monthly LLM Token Quota')
    ).not.toBeInTheDocument();
    expect(mockAlertCount).not.toHaveBeenCalled();
    expect(mockTokenUsage).not.toHaveBeenCalled();
    expect(mockReadCountdown).not.toHaveBeenCalled();
    expect(mockReadTopUps).not.toHaveBeenCalled();
  });

  it('sends a signed-out visitor to the login', async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(UsagePage()).rejects.toThrow('NEXT_REDIRECT');
    expect(mockRedirect).toHaveBeenCalledWith('/login');
  });
});

describe('/dashboard redirect', () => {
  it.each([
    ['PRO', '/terminal'],
    ['FREE', '/free'],
  ])('sends a %s user to %s', async (tier, destination) => {
    mockRedirect.mockClear();
    mockGetSession.mockResolvedValue({ user: { id: 'user-1', tier } });

    await expect(DashboardRedirectPage()).rejects.toThrow('NEXT_REDIRECT');
    expect(mockRedirect).toHaveBeenCalledWith(destination);
  });
});
