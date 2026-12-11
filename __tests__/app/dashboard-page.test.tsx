/**
 * Dashboard overview page — every usage figure comes from real data
 *
 * Product rule: nothing invented is shown to a signed-in user (and the page is
 * also what the /terminal-ads dashboard screenshot is taken from). "API Usage"
 * and "Chart Views" were removed because nothing records either figure. Recent
 * Alerts shows only the stored target: no current price is read here.
 */

import { render, screen } from '@testing-library/react';

const mockGetSession = jest.fn();
const mockAlertCount = jest.fn();
const mockAlertFindMany = jest.fn();

jest.mock('@/lib/auth/session', () => ({
  getSession: () => mockGetSession(),
}));

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    alert: {
      count: () => mockAlertCount(),
      findMany: () => mockAlertFindMany(),
    },
  },
}));

jest.mock('@/lib/i18n/server-locale', () => ({
  getServerLanguage: async () => 'en-US',
}));

jest.mock('next/navigation', () => ({
  redirect: jest.fn(),
}));

// Client widgets with their own suites; they hold no figure of this page.
jest.mock('@/components/layout/app-header', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/components/dashboard/upgrade-prompt', () => ({
  UpgradePrompt: () => null,
}));

import DashboardPage from '@/app/dashboard/page';

function storedAlert(id: string, condition: Record<string, unknown>) {
  return {
    id,
    name: id,
    symbol: 'XAUUSD',
    timeframe: 'M5',
    condition: JSON.stringify(condition),
    alertType: 'PRICE_ALERT',
    isActive: true,
    lastTriggered: null,
    triggerCount: 0,
    createdAt: new Date('2026-12-01T00:00:00Z'),
  };
}

async function renderDashboard(tier: 'FREE' | 'PRO'): Promise<void> {
  mockGetSession.mockResolvedValue({
    user: { id: 'user-1', name: 'Test Trader', tier },
  });
  render(await DashboardPage());
}

describe('DashboardPage usage figures', () => {
  beforeEach(() => {
    mockAlertCount.mockResolvedValue(7);
    mockAlertFindMany.mockResolvedValue([]);
  });

  it.each(['FREE', 'PRO'] as const)(
    'shows no API usage or chart view card to a %s user',
    async (tier) => {
      await renderDashboard(tier);

      expect(screen.queryByText('API Usage')).not.toBeInTheDocument();
      expect(screen.queryByText('42/60')).not.toBeInTheDocument();
      expect(screen.queryByText('requests this hour')).not.toBeInTheDocument();
      expect(screen.queryByText('Chart Views')).not.toBeInTheDocument();
      expect(screen.queryByText('156')).not.toBeInTheDocument();
      expect(screen.queryByText('from last week')).not.toBeInTheDocument();
    }
  );

  it('shows a PRO user the active alert usage counted in the database', async () => {
    await renderDashboard('PRO');

    expect(screen.getByText('Active Alerts')).toBeInTheDocument();
    expect(screen.getByText('7/100')).toBeInTheDocument();
  });

  it('shows the stored target price of an alert and no current price', async () => {
    mockAlertFindMany.mockResolvedValue([
      storedAlert('breakout', { type: 'price_above', targetValue: 4150.5 }),
    ]);

    await renderDashboard('PRO');

    expect(screen.getByText(/Target: \$4150\.50/)).toBeInTheDocument();
    expect(screen.queryByText(/Current:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Distance:/)).not.toBeInTheDocument();
  });

  it('shows no target price for a drawing line alert', async () => {
    // The condition of POST /api/alerts/line holds a level name, not a price.
    mockAlertFindMany.mockResolvedValue([
      storedAlert('trendline', { targetLevel: 'base', direction: 'any' }),
    ]);

    await renderDashboard('PRO');

    expect(screen.getByText('trendline')).toBeInTheDocument();
    expect(screen.queryByText(/Target:/)).not.toBeInTheDocument();
  });
});
