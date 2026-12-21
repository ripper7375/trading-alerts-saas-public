import { act, render, screen, within } from '@testing-library/react';

let mockLanguage = 'en-US';
const mockRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    language: mockLanguage,
    formatDateTime: (utc: number | string | Date) =>
      new Date(utc).toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
  }),
}));

let mockOnSignal: (() => void) | null = null;
jest.mock('@/components/usage/pro-time-push-bridge', () => ({
  ProTimePushBridge: ({ onSignal }: { onSignal: () => void }) => {
    mockOnSignal = onSignal;
    return <div data-testid="push-bridge-stub" />;
  },
}));

import {
  ProPlanCountdown,
  type ProPlanCountdownLabels,
} from '@/components/usage/pro-plan-countdown';
import type { ActiveProCountdownSnapshot } from '@/lib/billing/pro-countdown/types';

const LABELS: ProPlanCountdownLabels = {
  title: 'Remaining Time on PRO Plan',
  note: 'When the countdown reaches zero, your PRO features stay on until our next automatic plan check. After that, your account returns to the FREE plan.',
  accessUntil:
    'PRO features stay available until about {time}, when the next automatic plan check runs.',
  ended: 'Your PRO time has run out.',
  switching: 'Your account is switching to the FREE plan.',
  added: '{amount} added from a Reseller code',
  dateChanged: 'Your PRO end date was updated.',
  stale: 'Could not refresh. Showing the last known time.',
  ariaLabel: 'Remaining time on PRO plan: {duration}',
  endsOn: 'PRO ends on:',
  expiringChip: 'Expires soon',
  redeemCta: 'Activate your PRO pass',
};

const snapshotAt = (serverNow: string): ActiveProCountdownSnapshot => ({
  version: 1,
  serverNow,
  state: 'ACTIVE',
  endsAt: '2027-04-08T18:00:00.000Z',
  expiringAt: '2027-04-05T18:00:00.000Z',
  accessEndsAt: '2027-04-08T18:50:00.000Z',
});

const ACCESS_LINE =
  'PRO features stay available until about 2027-04-08 18:50 UTC, when the next automatic plan check runs.';

const mockFetch = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  mockLanguage = 'en-US';
  mockRefresh.mockReset();
  mockFetch.mockReset();
  mockFetch.mockImplementation(() => new Promise(() => {}));
  global.fetch = mockFetch as unknown as typeof fetch;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function renderAt(serverNow: string, push = false) {
  jest.setSystemTime(new Date(serverNow));
  return render(
    <ProPlanCountdown
      initialSnapshot={snapshotAt(serverNow)}
      labels={LABELS}
      push={push}
    />
  );
}

const segmentText = (unit: string): string =>
  screen.getByTestId(`pro-countdown-segment-${unit}`).textContent ?? '';

describe('ProPlanCountdown push', () => {
  beforeEach(() => {
    mockOnSignal = null;
  });

  it('renders the push bridge only when push is on', () => {
    const off = renderAt('2026-12-21T05:44:18.000Z');
    expect(screen.queryByTestId('push-bridge-stub')).toBeNull();
    off.unmount();

    renderAt('2026-12-21T05:44:18.000Z', true);
    expect(screen.getByTestId('push-bridge-stub')).toBeInTheDocument();
  });

  it('the bridge signal re-reads the plan', async () => {
    renderAt('2026-12-21T05:44:18.000Z', true);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6_000);
    });
    expect(mockFetch).not.toHaveBeenCalled();

    act(() => {
      mockOnSignal?.();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('ProPlanCountdown', () => {
  it('RUNNING shows the digits, the end date and the note', () => {
    renderAt('2026-12-21T05:44:18.000Z');
    expect(
      ['month', 'day', 'hour', 'minute', 'second'].map(segmentText)
    ).toEqual(['3months', '18days', '12hours', '15minutes', '42seconds']);
    const timer = screen.getByRole('timer');
    expect(timer).toHaveAttribute('aria-live', 'off');
    expect(timer).toHaveAttribute(
      'aria-label',
      'Remaining time on PRO plan: 3 months, 18 days, 12 hours, and 15 minutes'
    );
    expect(screen.getByText('PRO ends on:')).toBeInTheDocument();
    expect(
      document.querySelector('time[datetime="2027-04-08T18:00:00.000Z"]')
    ).not.toBeNull();
    expect(screen.getByText(LABELS.note)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText('Expires soon')).toBeNull();
  });

  it('EXPIRING shows the chip, the access line and the redeem link, not the note', () => {
    renderAt('2027-04-06T12:00:00.000Z');
    expect(screen.getByText('Expires soon')).toBeInTheDocument();
    expect(screen.getByText(ACCESS_LINE)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Activate your PRO pass' });
    expect(link).toHaveAttribute('href', '/redeem');
    expect(screen.queryByText(LABELS.note)).toBeNull();
  });

  it('ENDED shows the run-out message, the access line, zeros and the link', () => {
    renderAt('2027-04-08T18:10:00.000Z');
    expect(screen.getByText('Your PRO time has run out.')).toBeInTheDocument();
    expect(screen.getByText(ACCESS_LINE)).toBeInTheDocument();
    for (const unit of ['month', 'day', 'hour', 'minute', 'second']) {
      const segment = screen.getByTestId(`pro-countdown-segment-${unit}`);
      expect(segment.textContent?.startsWith('0')).toBe(true);
      expect(segment.className).toMatch(/opacity/);
    }
    expect(
      screen.getByRole('link', { name: 'Activate your PRO pass' })
    ).toHaveAttribute('href', '/redeem');
    expect(screen.queryByText(LABELS.note)).toBeNull();
  });

  it('SWITCHING shows the switching message and the link, not the access line', () => {
    renderAt('2027-04-08T18:55:00.000Z');
    expect(
      screen.getByText('Your account is switching to the FREE plan.')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Activate your PRO pass' })
    ).toBeInTheDocument();
    expect(screen.queryByText(ACCESS_LINE)).toBeNull();
    expect(screen.queryByText('Your PRO time has run out.')).toBeNull();
  });

  it('announces entering ENDED once', async () => {
    renderAt('2027-04-08T17:59:58.000Z');
    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status.textContent).toBe('');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    expect(status.textContent).toBe('Your PRO time has run out.');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(status.textContent).toBe('Your PRO time has run out.');
  });

  it('shows the added chip in the status region, then removes it', async () => {
    renderAt('2026-12-21T05:44:18.000Z');
    mockFetch.mockImplementation(() =>
      Promise.resolve({
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: () =>
          Promise.resolve({
            ...snapshotAt(new Date(Date.now()).toISOString()),
            endsAt: '2027-05-08T18:00:00.000Z',
            expiringAt: '2027-05-05T18:00:00.000Z',
            accessEndsAt: '2027-05-08T18:50:00.000Z',
          }),
      })
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    const status = screen.getByRole('status');
    expect(
      within(status).getByText(/30 days added from a Reseller code/)
    ).toBeInTheDocument();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(12_000);
    });
    expect(status.textContent).toBe('');
  });

  it('ar: separators are hidden from assistive technology and labels are not English', () => {
    mockLanguage = 'ar';
    renderAt('2026-12-21T05:44:18.000Z');
    const separators = screen.getAllByTestId('pro-countdown-separator');
    expect(separators).toHaveLength(4);
    for (const separator of separators) {
      expect(separator).toHaveAttribute('aria-hidden', 'true');
    }
    for (const word of ['months', 'days', 'hours', 'minutes', 'seconds']) {
      expect(screen.queryByText(word)).toBeNull();
    }
  });
});
