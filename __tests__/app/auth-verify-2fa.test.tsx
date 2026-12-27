/**
 * verify-2fa page bridge-path tests (Session 4B-21, DECISION-LOG.md F56/F57)
 *
 * Covers the new NEXT_PUBLIC_AUTH_BRIDGE_ENABLED-gated login-completion
 * branch (calls /api/auth/token-login with the '__2fa_verified__' sentinel
 * instead of next-auth/react's signIn) and confirms the default (flag off)
 * path is unchanged.
 *
 * CODE-01A: the page posts the one-use COMPLETION token the verify step
 * returns, never the challenge from the URL, and it shows success only when
 * the sign-in itself succeeded.
 *
 * A refused code has three states: attempts left on this sign-in step, the
 * step expired (429 CHALLENGE_EXPIRED or 401), and the user's cooldown
 * (429 USER_COOLDOWN) with a countdown.
 */
import React from 'react';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockGet = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useSearchParams: () => ({ get: mockGet }),
  // LocaleProvider (now mounted via withLocale() below) calls usePathname()
  // -- Session 9-2's own public-pages.test.tsx established this same stub.
  usePathname: () => '/',
}));

jest.mock('next/link', () => {
  return function MockLink({
    children,
    href,
  }: {
    children: React.ReactNode;
    href: string;
  }) {
    return <a href={href}>{children}</a>;
  };
});

const mockSignIn = jest.fn();
const mockGetSession = jest.fn();
jest.mock('next-auth/react', () => ({
  signIn: (...args: unknown[]) => mockSignIn(...args),
  getSession: () => mockGetSession(),
}));

const mockIsAuthBridgeEnabled = jest.fn();
jest.mock('@/lib/auth/auth-bridge-flag', () => ({
  isAuthBridgeEnabled: () => mockIsAuthBridgeEnabled(),
}));

// Post-2FA landing is a full page load, not a router push -- see
// lib/auth/post-login-navigation.ts.
const mockNavigateAfterLogin = jest.fn();
jest.mock('@/lib/auth/post-login-navigation', () => ({
  navigateAfterLogin: (destination: string) =>
    mockNavigateAfterLogin(destination),
}));

import TwoFactorVerificationPage from '@/app/(auth)/verify-2fa/page';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

// The verify-2fa page now calls useLocale() (Session 9-3) -- needs a
// LocaleProvider ancestor. Pre-seed localStorage with a known preference so
// LocaleProvider's first-visit branch never fires its real geo-IP fetch()
// (LESSONS-LEARNED.md L40) -- this file's own tests assert an exact
// global.fetch call count (only /api/user/2fa/verify), which a stray
// LocaleProvider fetch would break.
function withLocale(ui: React.ReactElement) {
  return <LocaleProvider>{ui}</LocaleProvider>;
}

function typeCode(): void {
  const inputs = screen.getAllByLabelText(/^Digit \d$/);
  const code = ['1', '2', '3', '4', '5', '6'];
  inputs.forEach((input, i) => {
    fireEvent.change(input, { target: { value: code[i] } });
  });
}

/** What POST /api/user/2fa/verify answers once the code was right. */
const VERIFIED_BODY = {
  success: true,
  verified: true,
  method: 'totp',
  completionToken: 'completion-token-xyz',
};

/** The page navigates 1.5 s after a successful sign-in. */
const NAVIGATION_DELAY_MS = 1500;

describe('verify-2fa page', () => {
  // A test that ends in success leaves that 1.5 s navigation timer running; it would fire during a
  // later test and fake a navigation there. Each test clears the ones it started.
  const navigationTimers: ReturnType<typeof setTimeout>[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
    mockGet.mockReturnValue('login-token-abc');
    mockGetSession.mockResolvedValue(null);
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    const realSetTimeout = global.setTimeout;
    jest.spyOn(global, 'setTimeout').mockImplementation(((
      handler: TimerHandler,
      delay?: number,
      ...args: unknown[]
    ) => {
      const id = realSetTimeout(handler as () => void, delay, ...args);
      if (delay === NAVIGATION_DELAY_MS) navigationTimers.push(id);
      return id;
    }) as unknown as typeof setTimeout);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    navigationTimers.splice(0).forEach((id) => clearTimeout(id));
  });

  it('calls signIn with the completion token (not the challenge) when the bridge flag is off', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(false);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => VERIFIED_BODY,
    });
    mockSignIn.mockResolvedValue({ ok: true, error: null });

    render(withLocale(<TwoFactorVerificationPage />));
    typeCode();

    await waitFor(() =>
      expect(mockSignIn).toHaveBeenCalledWith('credentials', {
        email: '__2fa_verified__',
        password: 'completion-token-xyz',
        redirect: false,
      })
    );
    expect(global.fetch).toHaveBeenCalledTimes(1); // only /api/user/2fa/verify
    // The challenge from the URL went to the verify step and nowhere else.
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/user/2fa/verify',
      expect.objectContaining({
        body: JSON.stringify({ code: '123456', token: 'login-token-abc' }),
      })
    );
  });

  it('calls token-login with the completion token instead of signIn when the bridge flag is on, then refreshes the session', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => VERIFIED_BODY,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ user: { id: '1', role: 'USER' } }),
      });

    render(withLocale(<TwoFactorVerificationPage />));
    typeCode();

    await waitFor(() =>
      expect(global.fetch).toHaveBeenNthCalledWith(
        2,
        '/api/auth/token-login',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            email: '__2fa_verified__',
            password: 'completion-token-xyz',
          }),
        })
      )
    );
    await waitFor(() => expect(mockGetSession).toHaveBeenCalled());
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it('shows an error and does not navigate when NextAuth refuses the sign-in', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(false);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => VERIFIED_BODY,
    });
    mockSignIn.mockResolvedValue({ ok: false, error: 'INVALID_CREDENTIALS' });

    render(withLocale(<TwoFactorVerificationPage />));
    typeCode();

    expect(
      await screen.findByText('Session expired. Please log in again.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Verified!')).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 1700));
    expect(mockNavigateAfterLogin).not.toHaveBeenCalled();
  });

  it('goes to the suspended page when NextAuth refuses a banned account', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(false);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => VERIFIED_BODY,
    });
    mockSignIn.mockResolvedValue({ ok: false, error: 'ACCOUNT_BANNED' });

    render(withLocale(<TwoFactorVerificationPage />));
    typeCode();

    // The spent code step is replaced, so "back" does not return to it.
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/account-suspended')
    );
    expect(
      screen.queryByText('Session expired. Please log in again.')
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Verified!')).not.toBeInTheDocument();
    expect(mockNavigateAfterLogin).not.toHaveBeenCalled();
  });

  it('goes to the suspended page when the bridge sign-in refuses a banned account', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => VERIFIED_BODY,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403,
        json: async () => ({
          error: 'ACCOUNT_BANNED',
          code: 'ACCOUNT_BANNED',
        }),
      });

    render(withLocale(<TwoFactorVerificationPage />));
    typeCode();

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith('/account-suspended')
    );
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(screen.queryByText('Verified!')).not.toBeInTheDocument();
  });

  it('shows an error and does not navigate when the bridge sign-in is refused', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => VERIFIED_BODY,
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: 'INVALID_CREDENTIALS' }),
      });

    render(withLocale(<TwoFactorVerificationPage />));
    typeCode();

    expect(
      await screen.findByText('Session expired. Please log in again.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Verified!')).not.toBeInTheDocument();
    expect(mockGetSession).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 1700));
    expect(mockNavigateAfterLogin).not.toHaveBeenCalled();
  });

  it.each([[false], [true]])(
    'shows an error and signs nobody in when the verify answer carries no completion token (bridge %s)',
    async (bridge) => {
      mockIsAuthBridgeEnabled.mockReturnValue(bridge);
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ success: true, verified: true, method: 'totp' }),
      });

      render(withLocale(<TwoFactorVerificationPage />));
      typeCode();

      expect(
        await screen.findByText('Something went wrong. Please try again.')
      ).toBeInTheDocument();
      expect(mockSignIn).not.toHaveBeenCalled();
      expect(global.fetch).toHaveBeenCalledTimes(1); // no token-login call either
      expect(screen.queryByText('Verified!')).not.toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 1700));
      expect(mockNavigateAfterLogin).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['a safe callbackUrl forwarded by the login form', '/alerts', '/alerts'],
    ['an off-site callbackUrl', 'https://evil.example/', '/terminal'],
    ['no callbackUrl', null, '/terminal'],
  ])(
    'lands on the right page for %s',
    async (_label, callbackUrl, expected) => {
      mockGet.mockImplementation((key: string) =>
        key === 'token'
          ? 'login-token-abc'
          : key === 'callbackUrl'
            ? callbackUrl
            : null
      );
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => VERIFIED_BODY,
      });
      mockSignIn.mockResolvedValue({ ok: true, error: null });

      render(withLocale(<TwoFactorVerificationPage />));
      typeCode();

      await waitFor(
        () => expect(mockNavigateAfterLogin).toHaveBeenCalledWith(expected),
        { timeout: 3000 }
      );
      expect(mockPush).not.toHaveBeenCalled();
    }
  );

  // ── Recovery: what the page says when a code is refused ─────────────────

  /** What the verify step answers when it refuses. */
  function refusal(status: number, body: Record<string, unknown>) {
    return { ok: false, status, json: async () => body };
  }

  const WRONG_CODE = refusal(400, { error: 'Invalid verification code' });
  const WRONG_BACKUP_CODE = refusal(400, { error: 'Invalid backup code' });
  const TOO_MANY = 'Too many attempts. Please log in again.';

  function renderPage() {
    mockIsAuthBridgeEnabled.mockReturnValue(false);
    return render(withLocale(<TwoFactorVerificationPage />));
  }

  function withCallbackUrl(callbackUrl: string | null): void {
    mockGet.mockImplementation((key: string) =>
      key === 'token'
        ? 'login-token-abc'
        : key === 'callbackUrl'
          ? callbackUrl
          : null
    );
  }

  /** One authenticator code, and the wait for the page to take the answer. */
  async function submitCode(): Promise<void> {
    typeCode();
    await act(async () => {});
  }

  async function submitBackupCode(): Promise<void> {
    fireEvent.change(screen.getByLabelText('Backup code'), {
      target: { value: 'abcd-1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use Backup Code' }));
    await act(async () => {});
  }

  function toggle(name: 'Use Backup Code' | 'Use Authenticator App'): void {
    fireEvent.click(screen.getByRole('button', { name }));
  }

  const attemptsLeft = (count: number) =>
    `Attempts left on this sign-in step: ${count}`;
  const BACKUP_HINT = /choose "Use Backup Code" now/i;

  function expectNoCodeEntry(): void {
    expect(screen.queryByLabelText(/^Digit \d$/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Backup code')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  }

  describe('attempts left on this sign-in step', () => {
    it('counts down after each wrong code and shows nothing before the first', async () => {
      (global.fetch as jest.Mock).mockResolvedValue(WRONG_CODE);
      renderPage();
      expect(screen.queryByText(/Attempts left/)).not.toBeInTheDocument();

      await submitCode();
      expect(screen.getByText(attemptsLeft(4))).toBeInTheDocument();
      expect(screen.getByText('Invalid verification code')).toBeInTheDocument();
      expect(screen.queryByText(BACKUP_HINT)).not.toBeInTheDocument();

      await submitCode();
      expect(screen.getByText(attemptsLeft(3))).toBeInTheDocument();
      expect(screen.queryByText(BACKUP_HINT)).not.toBeInTheDocument();
    });

    it('nudges to a backup code from the 3rd wrong code, and keeps the count across the two forms', async () => {
      (global.fetch as jest.Mock).mockResolvedValue(WRONG_CODE);
      renderPage();
      await submitCode();
      await submitCode();
      await submitCode();

      expect(screen.getByText(attemptsLeft(2))).toBeInTheDocument();
      expect(screen.getByText(BACKUP_HINT)).toBeInTheDocument();

      toggle('Use Backup Code');
      expect(screen.getByText(attemptsLeft(2))).toBeInTheDocument();
      expect(screen.queryByText(BACKUP_HINT)).not.toBeInTheDocument();

      (global.fetch as jest.Mock).mockResolvedValue(WRONG_BACKUP_CODE);
      await submitBackupCode();
      expect(screen.getByText(attemptsLeft(1))).toBeInTheDocument();

      toggle('Use Authenticator App');
      expect(screen.getByText(attemptsLeft(1))).toBeInTheDocument();
      expect(screen.getByText(BACKUP_HINT)).toBeInTheDocument();
    });

    it('takes the code entry away after the 5th wrong code, before a 6th can be wasted', async () => {
      (global.fetch as jest.Mock).mockResolvedValue(WRONG_CODE);
      renderPage();
      for (let attempt = 1; attempt <= 5; attempt += 1) await submitCode();

      expect(
        screen.getByRole('heading', { name: 'Verification Step Expired' })
      ).toBeInTheDocument();
      expectNoCodeEntry();
      expect(global.fetch).toHaveBeenCalledTimes(5);
    });

    it.each([
      [500, 'Failed to verify two-factor authentication'],
      [503, 'Verification is temporarily unavailable. Please try again.'],
    ])('does not count a %s answer as a wrong code', async (status, error) => {
      (global.fetch as jest.Mock).mockResolvedValue(refusal(status, { error }));
      renderPage();

      await submitCode();

      expect(screen.getByText(error)).toBeInTheDocument();
      expect(screen.queryByText(/Attempts left/)).not.toBeInTheDocument();
    });

    it("shows operation-service's message, not its HTTP error name", async () => {
      (global.fetch as jest.Mock).mockResolvedValue(
        refusal(400, {
          statusCode: 400,
          error: 'Bad Request',
          message: 'Invalid verification code',
        })
      );
      renderPage();

      await submitCode();

      expect(screen.getByText('Invalid verification code')).toBeInTheDocument();
      expect(screen.queryByText('Bad Request')).not.toBeInTheDocument();
    });
  });

  describe('the sign-in step expired', () => {
    it.each([
      [429, { error: TOO_MANY, reason: 'CHALLENGE_EXPIRED' }],
      [429, { error: TOO_MANY }],
      [
        401,
        {
          error: 'Invalid or expired verification token. Please log in again.',
        },
      ],
    ])(
      'replaces the code entry with the way back after a %s %j',
      async (status, body) => {
        (global.fetch as jest.Mock).mockResolvedValue(refusal(status, body));
        renderPage();

        await submitCode();

        expect(
          screen.getByRole('heading', { name: 'Verification Step Expired' })
        ).toBeInTheDocument();
        expectNoCodeEntry();
        expect(
          screen.getByText(/unused Backup Codes are still valid/)
        ).toBeInTheDocument();
        expect(screen.getByText(/allows 5 attempts/)).toBeInTheDocument();
        expect(
          screen.getAllByRole('listitem').map((item) => item.textContent)
        ).toEqual([
          expect.stringContaining('Return to Sign In'),
          expect.stringContaining('Use Backup Code'),
          expect.stringContaining('8-character Backup Code'),
        ]);
        expect(screen.getByText(/15 minutes/)).toBeInTheDocument();
        expect(
          screen.getByRole('link', { name: 'Return to Sign In' })
        ).toHaveAttribute('href', '/login');
      }
    );

    it('is reached from the backup code form too', async () => {
      (global.fetch as jest.Mock).mockResolvedValue(
        refusal(429, { error: TOO_MANY, reason: 'CHALLENGE_EXPIRED' })
      );
      renderPage();
      toggle('Use Backup Code');

      await submitBackupCode();

      expectNoCodeEntry();
    });

    it.each([
      ['/alerts?tab=a', '/login?callbackUrl=%2Falerts%3Ftab%3Da'],
      ['/dashboard', '/login?callbackUrl=%2Fdashboard'],
      ['https://evil.example/', '/login'],
      ['/terminal', '/login'],
    ])(
      'carries the return address %s into the way back',
      async (callbackUrl, href) => {
        withCallbackUrl(callbackUrl);
        (global.fetch as jest.Mock).mockResolvedValue(
          refusal(429, { error: TOO_MANY, reason: 'CHALLENGE_EXPIRED' })
        );
        renderPage();

        await submitCode();

        expect(
          screen.getByRole('link', { name: 'Return to Sign In' })
        ).toHaveAttribute('href', href);
      }
    );
  });

  describe("the user's cooldown", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    function cooldown(retryAfterSeconds: unknown) {
      return refusal(429, {
        error: TOO_MANY,
        reason: 'USER_COOLDOWN',
        retryAfterSeconds,
      });
    }

    function pass(seconds: number): void {
      act(() => {
        jest.advanceTimersByTime(seconds * 1000);
      });
    }

    it('counts down every second to 00:00, then says so', async () => {
      (global.fetch as jest.Mock).mockResolvedValue(cooldown(125));
      renderPage();

      await submitCode();

      expectNoCodeEntry();
      expect(screen.getByRole('timer')).toHaveTextContent('02:05');
      expect(
        screen.getByText(/unused Backup Codes are safe/)
      ).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('');

      pass(1);
      expect(screen.getByRole('timer')).toHaveTextContent('02:04');
      pass(65);
      expect(screen.getByRole('timer')).toHaveTextContent('00:59');
      pass(59);
      expect(screen.getByRole('timer')).toHaveTextContent('00:00');
      expect(screen.getByRole('status')).toHaveTextContent(
        'The wait is over. Sign in again to get a new verification step.'
      );
      pass(10);
      expect(screen.getByRole('timer')).toHaveTextContent('00:00');
    });

    it('stops its interval at zero and when the page goes away', async () => {
      const stop = jest.spyOn(global, 'clearInterval');
      (global.fetch as jest.Mock).mockResolvedValue(cooldown(2));
      const first = renderPage();
      await submitCode();
      stop.mockClear();
      pass(2);
      expect(stop).toHaveBeenCalled();
      first.unmount();

      (global.fetch as jest.Mock).mockResolvedValue(cooldown(600));
      const second = renderPage();
      await submitCode();
      const running = jest.getTimerCount();
      second.unmount();

      expect(jest.getTimerCount()).toBe(running - 1);
    });

    it.each([[undefined], [0], [-5], [1.5], ['120'], [null]])(
      'waits the full 15 minutes when retryAfterSeconds is %j',
      async (value) => {
        (global.fetch as jest.Mock).mockResolvedValue(cooldown(value));
        renderPage();

        await submitCode();

        expect(screen.getByRole('timer')).toHaveTextContent('15:00');
      }
    );

    it('offers the way back with the return address', async () => {
      withCallbackUrl('/alerts');
      (global.fetch as jest.Mock).mockResolvedValue(cooldown(900));
      renderPage();

      await submitCode();

      expect(
        screen.getByRole('link', { name: 'Return to Sign In' })
      ).toHaveAttribute('href', '/login?callbackUrl=%2Falerts');
    });
  });
});
