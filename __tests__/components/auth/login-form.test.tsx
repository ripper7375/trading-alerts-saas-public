/**
 * LoginForm bridge-path tests (Session 4B-20, DECISION-LOG.md F56)
 *
 * Covers the new NEXT_PUBLIC_AUTH_BRIDGE_ENABLED-gated branch (calls
 * /api/auth/token-login) and confirms the default (flag off) path is
 * unchanged — still calls next-auth/react's signIn('credentials', ...).
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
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
  getProviders: jest.fn().mockResolvedValue(null),
}));

const mockIsAuthBridgeEnabled = jest.fn();
jest.mock('@/lib/auth/auth-bridge-flag', () => ({
  isAuthBridgeEnabled: () => mockIsAuthBridgeEnabled(),
}));

// Post-login landings are a full page load (window.location.assign), not a
// router push -- see lib/auth/post-login-navigation.ts.
const mockNavigateAfterLogin = jest.fn();
jest.mock('@/lib/auth/post-login-navigation', () => ({
  navigateAfterLogin: (destination: string) =>
    mockNavigateAfterLogin(destination),
}));

import LoginForm from '@/components/auth/login-form';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

// LoginForm now calls useLocale() (Session 9-3) -- needs a LocaleProvider
// ancestor. Pre-seed localStorage with a known preference so
// LocaleProvider's first-visit branch never fires its real geo-IP fetch()
// (LESSONS-LEARNED.md L40) -- this file's own tests assert exact
// global.fetch call counts/args for the auth-bridge endpoints.
function withLocale(ui: React.ReactElement) {
  return <LocaleProvider>{ui}</LocaleProvider>;
}

async function fillAndSubmit(): Promise<void> {
  fireEvent.change(screen.getByLabelText(/email address/i), {
    target: { value: 'alice@example.com' },
  });
  fireEvent.change(screen.getByLabelText(/^password$/i), {
    target: { value: 'Sup3r$ecret1' },
  });
  const submitButton = screen.getByRole('button', { name: 'Sign In' });
  await waitFor(() => expect(submitButton).not.toBeDisabled());
  fireEvent.click(submitButton);
}

describe('LoginForm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
    mockGetSession.mockResolvedValue(null);
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
  });

  it('calls next-auth/react signIn when the bridge flag is off (default, unchanged behavior)', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(false);
    mockSignIn.mockResolvedValue({ ok: true, error: null });

    render(withLocale(<LoginForm />));
    await fillAndSubmit();

    await waitFor(() =>
      expect(mockSignIn).toHaveBeenCalledWith('credentials', {
        email: 'alice@example.com',
        password: 'Sup3r$ecret1',
        redirect: false,
      })
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('calls token-login instead of signIn when the bridge flag is on', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ user: { id: '1', email: 'alice@example.com' } }),
    });

    render(withLocale(<LoginForm />));
    await fillAndSubmit();

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(
        '/api/auth/token-login',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            email: 'alice@example.com',
            password: 'Sup3r$ecret1',
          }),
        })
      )
    );
    expect(mockSignIn).not.toHaveBeenCalled();
  });

  it('forces a getSession() refresh after a successful bridge login (Entry Criterion 1, F57)', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ user: { id: '1', email: 'alice@example.com' } }),
    });

    render(withLocale(<LoginForm />));
    await fillAndSubmit();

    await waitFor(() => expect(mockGetSession).toHaveBeenCalled());
  });

  it('does not force a getSession() refresh when the bridge reports twoFactorRequired', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ twoFactorRequired: true, token: 'tok-123' }),
    });

    render(withLocale(<LoginForm />));
    await fillAndSubmit();

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith('/verify-2fa?token=tok-123')
    );
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it('redirects to /verify-2fa when the bridge reports twoFactorRequired', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ twoFactorRequired: true, token: 'tok-123' }),
    });

    render(withLocale(<LoginForm />));
    await fillAndSubmit();

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith('/verify-2fa?token=tok-123')
    );
  });

  describe('callbackUrl (return address after sign-in)', () => {
    afterEach(() => {
      window.history.replaceState({}, '', '/');
    });

    it('lands on a safe callbackUrl instead of the workbench', async () => {
      window.history.replaceState(
        {},
        '',
        '/login?callbackUrl=%2Fpro%2Fcurrency-index%2Fcompare'
      );
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      mockSignIn.mockResolvedValue({ ok: true, error: null });

      render(withLocale(<LoginForm />));
      await fillAndSubmit();

      await waitFor(
        () =>
          expect(mockNavigateAfterLogin).toHaveBeenCalledWith(
            '/pro/currency-index/compare'
          ),
        { timeout: 3000 }
      );
    });

    it('ignores an off-site callbackUrl (open redirect) and lands on the workbench', async () => {
      window.history.replaceState(
        {},
        '',
        '/login?callbackUrl=https%3A%2F%2Fevil.example%2F'
      );
      mockIsAuthBridgeEnabled.mockReturnValue(true);
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ user: { id: '1', email: 'alice@example.com' } }),
      });

      render(withLocale(<LoginForm />));
      await fillAndSubmit();

      await waitFor(
        () => expect(mockNavigateAfterLogin).toHaveBeenCalledWith('/terminal'),
        { timeout: 3000 }
      );
      expect(mockNavigateAfterLogin).not.toHaveBeenCalledWith(
        expect.stringContaining('evil.example')
      );
      // The landing must be a full load, never a client-side push: a push
      // keeps the pre-login SessionProvider state (header shows "Trader").
      expect(mockPush).not.toHaveBeenCalled();
    });

    it('carries a safe callbackUrl through the 2FA step', async () => {
      window.history.replaceState({}, '', '/login?callbackUrl=%2Falerts');
      mockIsAuthBridgeEnabled.mockReturnValue(true);
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ twoFactorRequired: true, token: 'tok-123' }),
      });

      render(withLocale(<LoginForm />));
      await fillAndSubmit();

      await waitFor(() =>
        expect(mockPush).toHaveBeenCalledWith(
          '/verify-2fa?token=tok-123&callbackUrl=%2Falerts'
        )
      );
    });
  });

  it('shows the unverified error state on an EMAIL_NOT_VERIFIED bridge response', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'EMAIL_NOT_VERIFIED', message: 'nope' }),
    });

    render(withLocale(<LoginForm />));
    await fillAndSubmit();

    await waitFor(() =>
      expect(screen.getByText(/verify your email address/i)).toBeInTheDocument()
    );
  });

  it('shows the invalid-credentials error state on any other bridge error', async () => {
    mockIsAuthBridgeEnabled.mockReturnValue(true);
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      json: async () => ({
        error: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
      }),
    });

    render(withLocale(<LoginForm />));
    await fillAndSubmit();

    await waitFor(() =>
      expect(screen.getByText(/invalid email or password/i)).toBeInTheDocument()
    );
  });

  // Session 6-12 a11y audit: the password-visibility toggle was icon-only
  // with no accessible name and tabIndex={-1} (unreachable by keyboard).
  it('exposes a keyboard-focusable, accessibly-named password visibility toggle', () => {
    mockIsAuthBridgeEnabled.mockReturnValue(false);
    render(withLocale(<LoginForm />));

    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).not.toHaveAttribute('tabindex', '-1');

    fireEvent.click(toggle);
    expect(
      screen.getByRole('button', { name: 'Hide password' })
    ).toBeInTheDocument();
  });

  describe('Quick Test Credentials helper panel (P0 hardening)', () => {
    const originalNodeEnv = Reflect.get(process.env, 'NODE_ENV');

    afterEach(() => {
      Reflect.set(process.env, 'NODE_ENV', originalNodeEnv);
    });

    it('renders non-admin quick test buttons in test/development but never renders admin buttons', () => {
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      render(withLocale(<LoginForm />));

      expect(screen.getByText(/Quick Test Credentials:/i)).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /FREE User/i })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /PRO User/i })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Admin Test/i })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Admin \(Fixed\)/i })
      ).not.toBeInTheDocument();
    });

    it('hides the Quick Test Credentials panel completely when NODE_ENV is production', () => {
      Reflect.set(process.env, 'NODE_ENV', 'production');
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      render(withLocale(<LoginForm />));

      expect(
        screen.queryByText(/Quick Test Credentials:/i)
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /FREE User/i })
      ).not.toBeInTheDocument();
    });
  });
  describe('deactivated account (F21)', () => {
    const TITLE =
      'This account has been deactivated or is scheduled for deletion.';

    afterEach(() => {
      window.history.replaceState(null, '', '/');
    });

    it('explains a deactivated account when NextAuth answers ACCOUNT_DEACTIVATED', async () => {
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      mockSignIn.mockResolvedValue({ ok: false, error: 'ACCOUNT_DEACTIVATED' });

      render(withLocale(<LoginForm />));
      await fillAndSubmit();

      expect(await screen.findByText(TITLE)).toBeInTheDocument();
      expect(
        screen.queryByText(/Invalid email or password/i)
      ).not.toBeInTheDocument();
    });

    it('explains a deactivated account when token-login answers ACCOUNT_DEACTIVATED', async () => {
      mockIsAuthBridgeEnabled.mockReturnValue(true);
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        json: async () => ({
          error: 'ACCOUNT_DEACTIVATED',
          message: 'This account is deactivated',
        }),
      });

      render(withLocale(<LoginForm />));
      await fillAndSubmit();

      expect(await screen.findByText(TITLE)).toBeInTheDocument();
    });

    it('explains it after an OAuth sign-in comes back as /login?error=ACCOUNT_DEACTIVATED', async () => {
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      window.history.replaceState(null, '', '/login?error=ACCOUNT_DEACTIVATED');

      render(withLocale(<LoginForm />));

      expect(await screen.findByText(TITLE)).toBeInTheDocument();
    });

    it('shows no deactivation notice for any other error code in the URL', () => {
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      window.history.replaceState(null, '', '/login?error=AccessDenied');

      render(withLocale(<LoginForm />));

      expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    });
  });

  describe('suspended (banned or terminated) account', () => {
    const GENERIC = 'Invalid email or password. Please try again.';

    it('goes to the suspended page when NextAuth answers ACCOUNT_BANNED', async () => {
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      mockSignIn.mockResolvedValue({ ok: false, error: 'ACCOUNT_BANNED' });

      render(withLocale(<LoginForm />));
      await fillAndSubmit();

      // Exactly this address: no query string, nothing about the person.
      await waitFor(() =>
        expect(mockPush).toHaveBeenCalledWith('/account-suspended')
      );
      expect(screen.queryByText(GENERIC)).not.toBeInTheDocument();
      expect(mockNavigateAfterLogin).not.toHaveBeenCalled();
    });

    it('goes to the suspended page when token-login answers ACCOUNT_BANNED', async () => {
      mockIsAuthBridgeEnabled.mockReturnValue(true);
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: false,
        json: async () => ({
          error: 'ACCOUNT_BANNED',
          code: 'ACCOUNT_BANNED',
          message: 'ACCOUNT_BANNED',
        }),
      });

      render(withLocale(<LoginForm />));
      await fillAndSubmit();

      await waitFor(() =>
        expect(mockPush).toHaveBeenCalledWith('/account-suspended')
      );
      expect(screen.queryByText(GENERIC)).not.toBeInTheDocument();
      expect(mockGetSession).not.toHaveBeenCalled();
    });

    it('keeps the generic message and stays on the page after a wrong password', async () => {
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      mockSignIn.mockResolvedValue({ ok: false, error: 'INVALID_CREDENTIALS' });

      render(withLocale(<LoginForm />));
      await fillAndSubmit();

      expect(await screen.findByText(GENERIC)).toBeInTheDocument();
      expect(mockPush).not.toHaveBeenCalled();
    });
  });

  describe('OAuth account not linked (CODE-05)', () => {
    const GENERIC = 'Invalid email or password. Please try again.';

    afterEach(() => {
      window.history.replaceState(null, '', '/');
    });

    it('shows the existing generic sign-in error after /login?error=OAuthAccountNotLinked', async () => {
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      window.history.replaceState(
        null,
        '',
        '/login?error=OAuthAccountNotLinked'
      );

      render(withLocale(<LoginForm />));

      expect(await screen.findByText(GENERIC)).toBeInTheDocument();
    });

    it('shows no sign-in error for a login page opened without an error code', () => {
      mockIsAuthBridgeEnabled.mockReturnValue(false);
      window.history.replaceState(null, '', '/login');

      render(withLocale(<LoginForm />));

      expect(screen.queryByText(GENERIC)).not.toBeInTheDocument();
    });
  });

  describe('OAuth server and provider errors', () => {
    const SERVER = 'Something went wrong. Please try again later.';
    const GENERIC = 'Invalid email or password. Please try again.';

    afterEach(() => {
      window.history.replaceState(null, '', '/');
    });

    it.each(['Callback', 'OAuthCallback', 'OAuthSignin', 'OAuthCreateAccount'])(
      'shows the server error after /login?error=%s',
      async (code) => {
        mockIsAuthBridgeEnabled.mockReturnValue(false);
        window.history.replaceState(null, '', `/login?error=${code}`);

        render(withLocale(<LoginForm />));

        expect(await screen.findByText(SERVER)).toBeInTheDocument();
        expect(screen.queryByText(GENERIC)).not.toBeInTheDocument();
      }
    );

    it.each(['/login', '/login?error=AccessDenied'])(
      'shows no error banner on %s',
      (url) => {
        mockIsAuthBridgeEnabled.mockReturnValue(false);
        window.history.replaceState(null, '', url);

        render(withLocale(<LoginForm />));

        expect(screen.queryByText(SERVER)).not.toBeInTheDocument();
        expect(screen.queryByText(GENERIC)).not.toBeInTheDocument();
      }
    );
  });
});
