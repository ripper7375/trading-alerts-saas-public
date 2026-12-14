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
