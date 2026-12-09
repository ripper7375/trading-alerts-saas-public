/**
 * Upgrade Success Page Tests (Session 6-8, A2-9)
 *
 * Verifies /upgrade/success confirms real PRO status via
 * GET /api/subscription (not the `upgrade` query param alone), since
 * Stripe's webhook can lag the redirect -- unauthenticated redirect, PRO
 * success card, and the still-processing (FREE tier) state with a working
 * "Check Again" retry.
 *
 * @module __tests__/pages/checkout/upgrade-success.test
 */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const mockPush = jest.fn();
// Stable object reference, matching next/navigation's real useRouter()
// (memoized across renders) -- a fresh literal per call would make
// fetchSubscription's useCallback (deps include `router` transitively via
// re-renders) recompute every render and re-fire its mount effect in a
// loop, a pure test-mock artifact unrelated to app behavior.
const mockRouter = { push: mockPush };
jest.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  usePathname: () => '/upgrade/success',
}));

const mockUseSession = jest.fn();
jest.mock('next-auth/react', () => ({
  useSession: () => mockUseSession(),
}));

import UpgradeSuccessPage from '@/app/upgrade/success/page';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const mockFetch = jest.fn();
global.fetch = mockFetch;

function renderUpgradeSuccess(): ReturnType<typeof render> {
  return render(
    <LocaleProvider>
      <UpgradeSuccessPage />
    </LocaleProvider>
  );
}

describe('UpgradeSuccessPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    // Pre-seed localStorage to satisfy L40 and prevent unmocked geo-IP fetch
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
  });

  it('redirects to login when unauthenticated', () => {
    mockUseSession.mockReturnValue({ data: null, status: 'unauthenticated' });
    renderUpgradeSuccess();

    expect(mockPush).toHaveBeenCalledWith(
      '/login?callbackUrl=/upgrade/success'
    );
  });

  it('renders the PRO success card once GET /api/subscription confirms PRO', async () => {
    mockUseSession.mockReturnValue({
      data: { user: { id: 'user-1' } },
      status: 'authenticated',
    });
    mockFetch.mockResolvedValueOnce(
      jsonResponse(200, {
        tier: 'PRO',
        status: 'active',
        subscription: { provider: 'STRIPE', planType: null },
        trial: {
          status: 'NONE',
          convertedAt: null,
          cancelledAt: null,
          hasUsedFreeTrial: false,
        },
      })
    );

    renderUpgradeSuccess();

    await waitFor(() => {
      expect(screen.getByText('Welcome to PRO!')).toBeInTheDocument();
    });
    expect(screen.getByText('Subscription Active')).toBeInTheDocument();
    expect(screen.getByText('100 Active Alerts')).toBeInTheDocument();
    // Neither a refresh rate nor an hourly API limit exists in the product.
    expect(document.body.textContent).not.toMatch(
      /requests\/hour|refresh rate|Priority Chart Updates/i
    );
    expect(
      screen.getByRole('link', { name: /go to dashboard/i })
    ).toHaveAttribute('href', '/dashboard');
  });

  it('shows a processing state and lets the user retry when still FREE', async () => {
    mockUseSession.mockReturnValue({
      data: { user: { id: 'user-1' } },
      status: 'authenticated',
    });
    mockFetch
      .mockResolvedValueOnce(
        jsonResponse(200, {
          tier: 'FREE',
          status: 'none',
          subscription: null,
          trial: {
            status: 'NONE',
            convertedAt: null,
            cancelledAt: null,
            hasUsedFreeTrial: false,
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          tier: 'PRO',
          status: 'active',
          subscription: { provider: 'STRIPE', planType: null },
          trial: {
            status: 'NONE',
            convertedAt: null,
            cancelledAt: null,
            hasUsedFreeTrial: false,
          },
        })
      );

    const user = userEvent.setup();
    renderUpgradeSuccess();

    await waitFor(() => {
      expect(screen.getByText('Finishing up your upgrade')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /check again/i }));

    await waitFor(() => {
      expect(screen.getByText('Welcome to PRO!')).toBeInTheDocument();
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('shows an "Activated" badge for a dLocal-originated upgrade', async () => {
    mockUseSession.mockReturnValue({
      data: { user: { id: 'user-1' } },
      status: 'authenticated',
    });
    mockFetch.mockResolvedValueOnce(
      jsonResponse(200, {
        tier: 'PRO',
        status: 'active',
        subscription: { provider: 'DLOCAL', planType: 'MONTHLY' },
        trial: {
          status: 'NONE',
          convertedAt: null,
          cancelledAt: null,
          hasUsedFreeTrial: false,
        },
      })
    );

    renderUpgradeSuccess();

    await waitFor(() => {
      expect(screen.getByText('Activated')).toBeInTheDocument();
    });
  });

  it('calls update() when GET /api/subscription confirms PRO', async () => {
    const mockUpdate = jest.fn().mockResolvedValue(undefined);
    mockUseSession.mockReturnValue({
      data: { user: { id: 'user-1', tier: 'FREE' } },
      status: 'authenticated',
      update: mockUpdate,
    });
    mockFetch.mockResolvedValueOnce(
      jsonResponse(200, {
        tier: 'PRO',
        status: 'active',
        subscription: { provider: 'STRIPE', planType: null },
        trial: {
          status: 'NONE',
          convertedAt: null,
          cancelledAt: null,
          hasUsedFreeTrial: false,
        },
      })
    );

    renderUpgradeSuccess();

    await waitFor(() => {
      expect(screen.getByText('Welcome to PRO!')).toBeInTheDocument();
    });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });
});

/**
 * TA-T4: StartTrial. The page asks the server, which checks the subscription; the Pixel repeats only
 * what the server says it recorded, under the same id.
 */
describe('UpgradeSuccessPage StartTrial', () => {
  const fbq = jest.fn();
  const EVENT_ID = `StartTrial:${'a'.repeat(64)}`;

  const PRO = {
    tier: 'PRO',
    status: 'trialing',
    subscription: { provider: 'STRIPE', planType: 'MONTHLY' },
  };

  function respond(tier: unknown, trial: Response): void {
    mockFetch.mockImplementation(async (url: string) =>
      url === '/api/tracking/trial' ? trial : jsonResponse(200, tier)
    );
  }

  const trialCalls = (): unknown[][] =>
    mockFetch.mock.calls.filter(([url]) => url === '/api/tracking/trial');

  async function renderPro(): Promise<void> {
    renderUpgradeSuccess();
    await waitFor(() => {
      expect(screen.getByText('Welcome to PRO!')).toBeInTheDocument();
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    window.history.replaceState({}, '', '/upgrade/success?upgrade=success');
    document.cookie = 'dt_consent=v1%3Aaccept; path=/';
    (window as unknown as { fbq?: unknown }).fbq = fbq;
    mockUseSession.mockReturnValue({
      data: { user: { id: 'user-1' } },
      status: 'authenticated',
    });
  });

  afterEach(() => {
    document.cookie = 'dt_consent=; Max-Age=0; path=/';
    delete (window as unknown as { fbq?: unknown }).fbq;
    window.history.replaceState({}, '', '/');
  });

  it('reports a recorded trial to the Pixel once, under the server id', async () => {
    respond(PRO, jsonResponse(200, { tracked: true, eventId: EVENT_ID }));

    await renderPro();

    await waitFor(() => expect(fbq).toHaveBeenCalled());
    expect(fbq.mock.calls).toEqual([
      ['track', 'StartTrial', {}, { eventID: EVENT_ID }],
    ]);
    expect(trialCalls()).toHaveLength(1);
    expect(
      JSON.parse((trialCalls()[0]![1] as RequestInit).body as string)
    ).toMatchObject({ path: '/upgrade/success' });
  });

  it('sends no value for a free trial, even if the answer carried one', async () => {
    respond(
      PRO,
      jsonResponse(200, {
        tracked: true,
        eventId: EVENT_ID,
        value: 29,
        currency: 'USD',
      })
    );

    await renderPro();

    await waitFor(() => expect(fbq).toHaveBeenCalled());
    expect(fbq).toHaveBeenCalledWith(
      'track',
      'StartTrial',
      {},
      { eventID: EVENT_ID }
    );
  });

  it.each([
    ['nothing was recorded (204)', jsonResponse(204, null)],
    ['the check failed', jsonResponse(503, { ok: false })],
  ])('tells Meta nothing when %s', async (_name, trial) => {
    respond(PRO, trial);

    await renderPro();

    await waitFor(() => expect(trialCalls()).toHaveLength(1));
    expect(fbq).not.toHaveBeenCalled();
    expect(screen.getByText('Welcome to PRO!')).toBeInTheDocument();
  });

  it('still renders when the tracking call throws', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url === '/api/tracking/trial') throw new Error('offline');
      return jsonResponse(200, PRO);
    });

    await renderPro();

    await waitFor(() => expect(trialCalls()).toHaveLength(1));
    expect(fbq).not.toHaveBeenCalled();
    expect(screen.getByText('Welcome to PRO!')).toBeInTheDocument();
  });

  it.each([
    ['without consent', ''],
    ['after a rejection', 'dt_consent=v1%3Areject; path=/'],
  ])('asks nothing %s', async (_name, cookie) => {
    document.cookie = 'dt_consent=; Max-Age=0; path=/';
    if (cookie) document.cookie = cookie;
    respond(PRO, jsonResponse(204, null));

    await renderPro();

    expect(trialCalls()).toHaveLength(0);
    expect(fbq).not.toHaveBeenCalled();
  });

  it('asks nothing while the plan is still FREE, whatever the address says', async () => {
    respond({ tier: 'FREE', subscription: null }, jsonResponse(204, null));

    renderUpgradeSuccess();
    await waitFor(() => {
      expect(screen.getByText('Finishing up your upgrade')).toBeInTheDocument();
    });

    expect(trialCalls()).toHaveLength(0);
  });

  it('does not call the Pixel on an address it may not be told', async () => {
    window.history.replaceState({}, '', '/upgrade/success?session_id=cs_123');
    respond(PRO, jsonResponse(200, { tracked: true, eventId: EVENT_ID }));

    await renderPro();

    await waitFor(() => expect(trialCalls()).toHaveLength(1));
    expect(fbq).not.toHaveBeenCalled();
  });
});
