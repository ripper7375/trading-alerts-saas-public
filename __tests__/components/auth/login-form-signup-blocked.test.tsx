/**
 * UB-5b: a first social sign-in the sign-up guard refused comes back to
 * `/login?error=SIGNUP_BLOCKED&signup_ref=SB-XXXXXX`. The page gives the support address and the
 * reference. A reference of any other shape is not shown: it comes from the address bar.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';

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

function renderAt(query: string) {
  window.history.replaceState({}, '', `/login${query}`);
  render(
    <LocaleProvider>
      <LoginForm />
    </LocaleProvider>
  );
}

beforeEach(() => {
  global.fetch = jest.fn();
  localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify(defaultPreferences));
});

afterEach(() => {
  window.history.replaceState({}, '', '/');
});

describe('a refused social sign-up on the login page', () => {
  it('gives the support address and the reference', async () => {
    renderAt('?error=SIGNUP_BLOCKED&signup_ref=SB-ABC123');

    expect(
      await screen.findByText(
        'We could not create your account. Please contact support at support@davintrade.app and quote the reference SB-ABC123.'
      )
    ).toBeInTheDocument();
  });

  it.each([
    '',
    '&signup_ref=call%20+1%20555',
    '&signup_ref=SB-ABC12',
    '&signup_ref=SB-ABC123-and-more',
  ])('says only that something went wrong for %j', async (ref) => {
    renderAt(`?error=SIGNUP_BLOCKED${ref}`);

    expect(
      await screen.findByText('Something went wrong. Please try again later.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/reference/)).toBeNull();
  });
});
