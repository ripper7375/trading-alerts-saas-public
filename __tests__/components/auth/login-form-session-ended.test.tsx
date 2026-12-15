/**
 * WS-21: the login page says once that a session ended.
 *
 * A browser whose device was signed out reaches /login through redirects that cannot add a query,
 * so the `jwt` callback leaves the cookie `dt-session-ended` (see lib/security/sign-in-alerts.ts).
 * The form shows one neutral notice when that cookie OR `?reason=session_ended` is present, then
 * deletes the cookie and drops the query, so a reload does not show it again. A visitor who simply
 * opens the page, or who signed out on purpose, sees nothing.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
  usePathname: () => '/login',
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
jest.mock('next-auth/react', () => ({
  signIn: jest.fn(),
  getSession: jest.fn().mockResolvedValue(null),
  getProviders: jest.fn().mockResolvedValue(null),
}));
jest.mock('@/lib/auth/auth-bridge-flag', () => ({
  isAuthBridgeEnabled: () => false,
}));
jest.mock('@/lib/auth/post-login-navigation', () => ({
  navigateAfterLogin: jest.fn(),
}));

import LoginForm from '@/components/auth/login-form';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';
import enUS from '@/lib/i18n/dictionaries/en-US.json';

// The server sets this cookie (lib/security/sign-in-alerts.ts pins the same literal in its own test).
const SESSION_ENDED_COOKIE = 'dt-session-ended';

const NOTICE =
  (enUS as Record<string, string>)['auth.login.session_ended'] ??
  'Your session has ended. Please sign in again.';

function renderForm() {
  return render(
    <LocaleProvider>
      <LoginForm />
    </LocaleProvider>
  );
}

function clearCookie(): void {
  document.cookie = `${SESSION_ENDED_COOKIE}=; Max-Age=0; path=/`;
}

beforeEach(() => {
  global.fetch = jest.fn();
  localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify(defaultPreferences));
  clearCookie();
  window.history.replaceState({}, '', '/login');
});

afterEach(() => {
  clearCookie();
  window.history.replaceState({}, '', '/');
});

describe('the session-ended notice on the login page', () => {
  it('has its English text in the dictionary', () => {
    expect((enUS as Record<string, string>)['auth.login.session_ended']).toBe(
      'Your session has ended. Please sign in again.'
    );
  });

  it('shows nothing to an ordinary visitor', async () => {
    renderForm();
    await screen.findByRole('button', { name: 'Sign In' });
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('shows the notice for the cookie, then deletes the cookie', async () => {
    document.cookie = `${SESSION_ENDED_COOKIE}=1; path=/`;

    renderForm();

    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    await waitFor(() =>
      expect(document.cookie).not.toContain(SESSION_ENDED_COOKIE)
    );
  });

  it('shows the notice for ?reason=session_ended, then drops the query', async () => {
    window.history.replaceState({}, '', '/login?reason=session_ended');

    renderForm();

    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('keeps the other query parameters when it drops the reason', async () => {
    window.history.replaceState(
      {},
      '',
      '/login?reason=session_ended&callbackUrl=%2Fterminal'
    );

    renderForm();

    await screen.findByText(NOTICE);
    await waitFor(() =>
      expect(window.location.search).toBe('?callbackUrl=%2Fterminal')
    );
  });

  it('shows it once: a second visit with nothing left shows nothing', async () => {
    document.cookie = `${SESSION_ENDED_COOKIE}=1; path=/`;
    window.history.replaceState({}, '', '/login?reason=session_ended');

    const first = renderForm();
    await screen.findByText(NOTICE);
    await waitFor(() =>
      expect(document.cookie).not.toContain(SESSION_ENDED_COOKIE)
    );
    first.unmount();

    renderForm();
    await screen.findByRole('button', { name: 'Sign In' });
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('ignores any other value of ?reason', async () => {
    window.history.replaceState({}, '', '/login?reason=something_else');

    renderForm();

    await screen.findByRole('button', { name: 'Sign In' });
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('ignores a cookie with another value', async () => {
    document.cookie = `${SESSION_ENDED_COOKIE}=0; path=/`;

    renderForm();

    await screen.findByRole('button', { name: 'Sign In' });
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('is announced politely, not as an error', async () => {
    document.cookie = `${SESSION_ENDED_COOKIE}=1; path=/`;

    renderForm();

    const notice = await screen.findByText(NOTICE);
    expect(notice.closest('[role="status"]')).not.toBeNull();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not hide a real sign-in error', async () => {
    document.cookie = `${SESSION_ENDED_COOKIE}=1; path=/`;
    window.history.replaceState({}, '', '/login?error=ACCOUNT_DEACTIVATED');

    renderForm();

    await screen.findByText(NOTICE);
    expect(
      screen.getByText(/deactivated or is scheduled for deletion/i)
    ).toBeInTheDocument();
  });

  it('goes away when the visitor starts to sign in', async () => {
    document.cookie = `${SESSION_ENDED_COOKIE}=1; path=/`;
    renderForm();
    await screen.findByText(NOTICE);

    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'alice@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: 'Sup3r$ecret1' },
    });
    const submit = screen.getByRole('button', { name: 'Sign In' });
    await waitFor(() => expect(submit).not.toBeDisabled());
    fireEvent.click(submit);

    await waitFor(() =>
      expect(screen.queryByText(NOTICE)).not.toBeInTheDocument()
    );
  });
});
