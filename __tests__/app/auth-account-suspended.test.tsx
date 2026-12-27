/**
 * /account-suspended: where a banned or terminated account lands after its credentials were proven
 * (login-form.tsx, verify-2fa and the OAuth `signIn` callback send it there). The page is public and
 * holds nothing about any account, so visiting it directly tells a stranger nothing.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';

jest.mock('next/navigation', () => ({
  usePathname: () => '/account-suspended',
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

import AccountSuspendedPage, {
  metadata,
} from '@/app/(auth)/account-suspended/page';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

function renderPage(): void {
  render(
    <LocaleProvider>
      <AccountSuspendedPage />
    </LocaleProvider>
  );
}

describe('account-suspended page', () => {
  beforeEach(() => {
    // A saved preference keeps LocaleProvider from its first-visit geo-IP fetch.
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
  });

  it('says the account is suspended and to contact the administrator', () => {
    renderPage();

    expect(
      screen.getByRole('heading', { name: 'Account Suspended' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Your account has been suspended. Please contact the administrator.'
      )
    ).toBeInTheDocument();
  });

  it('gives the existing support address', () => {
    renderPage();

    expect(
      screen.getByRole('link', { name: 'support@davintrade.app' })
    ).toHaveAttribute('href', 'mailto:support@davintrade.app');
  });

  // Until the appeal flow exists (UB-4), an appeal is a mail to support.
  it('offers an appeal: a mail to support with a fixed subject and nothing about the person', () => {
    renderPage();

    expect(
      screen.getByRole('link', { name: 'Appeal this decision' })
    ).toHaveAttribute(
      'href',
      'mailto:support@davintrade.app?subject=Account%20suspension%20appeal'
    );
  });

  it('leads back to sign-in', () => {
    renderPage();

    expect(
      screen.getByRole('link', { name: 'Return to Sign In' })
    ).toHaveAttribute('href', '/login');
  });

  // So that "Return to Sign In" does not bounce straight back here (the watcher reads it).
  it('remembers in this tab that it was shown', () => {
    renderPage();

    expect(sessionStorage.getItem('dt-suspended-seen')).toBe('1');
  });

  it('is kept out of search results', () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
