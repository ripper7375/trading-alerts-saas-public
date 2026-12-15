/**
 * Account Settings Page Tests (server + pending-deletion banner)
 *
 * Session 6-5: verifies the new server/client split of
 * /settings/account -- unauthenticated redirect, the pending-deletion
 * banner sourced from a direct Prisma read (PENDING vs CONFIRMED copy),
 * session-based cancellation clearing the banner, and the real "Manage
 * 2FA" link replacing the former dummy toggle (Finding B, option a --
 * the real 2FA flows live on /settings/security).
 *
 * @module __tests__/pages/settings/account-settings-page.test
 */

import {
  render as rtlRender,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

function render(ui: React.ReactElement) {
  return rtlRender(ui, { wrapper: LocaleProvider });
}

jest.mock('next/navigation', () => ({
  redirect: jest.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  usePathname: () => '/settings/account',
}));

jest.mock('next/link', () => {
  return function MockLink({
    children,
    href,
  }: {
    children: React.ReactNode;
    href: string;
  }): React.ReactElement {
    return <a href={href}>{children}</a>;
  };
});

const mockGetSession = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  getSession: () => mockGetSession(),
}));

const mockFindFirst = jest.fn();
const mockUserFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    accountDeletionRequest: {
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
    },
    user: {
      findUnique: (...args: unknown[]) => mockUserFindUnique(...args),
    },
  },
}));

const mockUseSession = jest.fn();
jest.mock('next-auth/react', () => ({
  useSession: () => mockUseSession(),
}));

import AccountSettingsPage from '@/app/settings/account/page';

function sessionsResponse(): Response {
  return {
    ok: true,
    json: async () => ({ sessions: [] }),
  } as Response;
}

describe('AccountSettingsPage (server component)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default: a credentials account that already has a password hash.
    mockUserFindUnique.mockResolvedValue({
      password: '$2b$12$hash-never-sent-to-client',
    });
    mockUseSession.mockReturnValue({ data: null });
    global.fetch = jest.fn(() =>
      Promise.resolve(sessionsResponse())
    ) as unknown as typeof fetch;
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify({
        countryCode: 'US',
        language: 'en-US',
        timezone: 'America/New_York',
        dateFormat: 'MDY',
        timeFormat: '12h',
        currency: 'USD',
      })
    );
  });

  it('redirects unauthenticated callers to /login', async () => {
    mockGetSession.mockResolvedValue(null);

    await expect(AccountSettingsPage()).rejects.toThrow('NEXT_REDIRECT:/login');
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it('renders with no pending-deletion banner when there is no active request', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockFindFirst.mockResolvedValue(null);

    const jsx = await AccountSettingsPage();
    render(jsx);

    expect(await screen.findByText('Account Settings')).toBeInTheDocument();
    expect(
      screen.queryByText('Account Deletion Pending')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Account Deletion Confirmed')
    ).not.toBeInTheDocument();
  });

  it('shows the PENDING banner (7-day link-expiry copy) with a working cancel button', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockFindFirst.mockResolvedValue({
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000),
      confirmedAt: null,
    });
    const fetchMock = jest.fn(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (
          url === '/api/user/account/deletion-cancel' &&
          init?.method === 'POST'
        ) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              success: true,
              message:
                'Account deletion cancelled. Your account will not be deleted.',
            }),
          } as Response);
        }
        return Promise.resolve(sessionsResponse());
      }
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    const user = userEvent.setup();

    const jsx = await AccountSettingsPage();
    render(jsx);

    expect(
      await screen.findByText('Account Deletion Pending')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Confirm via the link in your email/i)
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Cancel Deletion Request' })
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/user/account/deletion-cancel',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({}) })
      );
    });
    await waitFor(() => {
      expect(
        screen.queryByText('Account Deletion Pending')
      ).not.toBeInTheDocument();
    });
  });

  it('shows the CONFIRMED banner (24h execution-window copy)', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockFindFirst.mockResolvedValue({
      status: 'CONFIRMED',
      expiresAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000),
      confirmedAt: new Date(Date.now() - 1 * 60 * 60 * 1000),
    });

    const jsx = await AccountSettingsPage();
    render(jsx);

    expect(
      await screen.findByText('Account Deletion Confirmed')
    ).toBeInTheDocument();
    expect(
      screen.getByText(/permanently deleted in about/i)
    ).toBeInTheDocument();
  });

  it('links "Manage 2FA" to /settings/security instead of a local dummy toggle', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockFindFirst.mockResolvedValue(null);

    const jsx = await AccountSettingsPage();
    render(jsx);

    const link = await screen.findByRole('link', { name: 'Manage 2FA' });
    expect(link).toHaveAttribute('href', '/settings/security');
    expect(screen.queryByText('Enable 2FA')).not.toBeInTheDocument();
    expect(screen.queryByText('Disable 2FA')).not.toBeInTheDocument();
  });

  it('sets the pending banner immediately from the deletion-request response, without a reload', async () => {
    mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
    mockFindFirst.mockResolvedValue(null);
    const fetchMock = jest.fn(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (
          url === '/api/user/account/deletion-request' &&
          init?.method === 'POST'
        ) {
          return Promise.resolve({
            ok: true,
            json: async () => ({
              success: true,
              message:
                'Deletion request created. Check your email for confirmation.',
              requestId: 'req-1',
              expiresAt: new Date(
                Date.now() + 7 * 24 * 60 * 60 * 1000
              ).toISOString(),
            }),
          } as Response);
        }
        return Promise.resolve(sessionsResponse());
      }
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    const user = userEvent.setup();

    const jsx = await AccountSettingsPage();
    render(jsx);

    await user.click(screen.getByRole('button', { name: 'Delete Account' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByPlaceholderText('Type DELETE to confirm'),
      'DELETE'
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Delete Account' })
    );

    await waitFor(() => {
      expect(screen.getByText('Account Deletion Pending')).toBeInTheDocument();
    });
  });

  describe('password source (hasPassword)', () => {
    it('reads only the password column and passes just a boolean (never the hash) to the client', async () => {
      mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
      mockFindFirst.mockResolvedValue(null);

      const jsx = await AccountSettingsPage();

      expect(mockUserFindUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: { password: true },
      });
      expect(jsx.props.hasPassword).toBe(true);
      expect(JSON.stringify(jsx.props)).not.toContain('hash-never-sent');
    });

    it('passes hasPassword=false when User.password is null (social login)', async () => {
      mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
      mockFindFirst.mockResolvedValue(null);
      mockUserFindUnique.mockResolvedValue({ password: null });

      const jsx = await AccountSettingsPage();

      expect(jsx.props.hasPassword).toBe(false);
    });

    it('treats a missing user row as having no password', async () => {
      mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
      mockFindFirst.mockResolvedValue(null);
      mockUserFindUnique.mockResolvedValue(null);

      const jsx = await AccountSettingsPage();

      expect(jsx.props.hasPassword).toBe(false);
    });
  });

  describe('social-login account (no password)', () => {
    it('shows the Set Password card linking to /forgot-password and hides the Change Password form', async () => {
      mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
      mockFindFirst.mockResolvedValue(null);
      mockUserFindUnique.mockResolvedValue({ password: null });

      const jsx = await AccountSettingsPage();
      render(jsx);

      expect(await screen.findByText('Set a Password')).toBeInTheDocument();
      expect(screen.getByText(/signs in with a social login/i)).toBeVisible();
      expect(
        screen.getByRole('link', { name: 'Email Me a Password Setup Link' })
      ).toHaveAttribute('href', '/forgot-password');

      expect(
        screen.queryByLabelText('Current Password')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Update Password' })
      ).not.toBeInTheDocument();
      // The rest of the page still renders.
      expect(screen.getByRole('link', { name: 'Manage 2FA' })).toBeVisible();
    });

    it('does not show the Set Password card when the account has a password', async () => {
      mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
      mockFindFirst.mockResolvedValue(null);

      const jsx = await AccountSettingsPage();
      render(jsx);

      expect(await screen.findByLabelText('Current Password')).toBeVisible();
      expect(screen.queryByText('Set a Password')).not.toBeInTheDocument();
    });
  });

  describe('change-password form (account with a password)', () => {
    async function renderForm(): Promise<{
      user: ReturnType<typeof userEvent.setup>;
      fetchMock: jest.Mock;
    }> {
      mockGetSession.mockResolvedValue({ user: { id: 'user-1' } });
      mockFindFirst.mockResolvedValue(null);
      const fetchMock = jest.fn(() => Promise.resolve(sessionsResponse()));
      global.fetch = fetchMock as unknown as typeof fetch;
      const user = userEvent.setup();
      render(await AccountSettingsPage());
      await screen.findByLabelText('Current Password');
      return { user, fetchMock };
    }

    async function fillAndSubmit(
      user: ReturnType<typeof userEvent.setup>,
      current: string,
      next: string
    ): Promise<void> {
      await user.type(screen.getByLabelText('Current Password'), current);
      await user.type(screen.getByLabelText('New Password'), next);
      await user.type(screen.getByLabelText('Confirm New Password'), next);
      await user.click(screen.getByRole('button', { name: 'Update Password' }));
    }

    function failPasswordWith(
      fetchMock: jest.Mock,
      body: unknown,
      status = 400
    ): void {
      fetchMock.mockImplementation((input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === '/api/user/password') {
          return Promise.resolve({
            ok: false,
            status,
            json: async () => body,
          } as Response);
        }
        return Promise.resolve(sessionsResponse());
      });
    }

    it('shows the API message (string) instead of the generic "Bad Request"', async () => {
      const { user, fetchMock } = await renderForm();
      failPasswordWith(fetchMock, {
        statusCode: 400,
        message: 'New password must be different from current password',
        error: 'Bad Request',
      });

      await fillAndSubmit(user, 'OldPass123', 'OldPass123');

      expect(
        await screen.findByText(
          'New password must be different from current password'
        )
      ).toBeVisible();
      expect(screen.queryByText('Bad Request')).not.toBeInTheDocument();
    });

    it('shows the first message of a validation array', async () => {
      const { user, fetchMock } = await renderForm();
      failPasswordWith(fetchMock, {
        statusCode: 400,
        message: ['newPassword must be longer', 'second problem'],
        error: 'Bad Request',
      });

      await fillAndSubmit(user, 'OldPass123', 'NewPass456');

      expect(
        await screen.findByText('newPassword must be longer')
      ).toBeVisible();
      expect(screen.queryByText('second problem')).not.toBeInTheDocument();
    });

    it('falls back to data.error, then to the translated generic message', async () => {
      const { user, fetchMock } = await renderForm();
      failPasswordWith(fetchMock, { error: 'Current password is incorrect' });

      await fillAndSubmit(user, 'OldPass123', 'NewPass456');
      expect(
        await screen.findByText('Current password is incorrect')
      ).toBeVisible();

      failPasswordWith(fetchMock, {});
      await user.click(screen.getByRole('button', { name: 'Update Password' }));
      expect(
        await screen.findByText('Failed to change password')
      ).toBeVisible();
    });

    it('clears the stale error as soon as any password field is edited', async () => {
      const { user, fetchMock } = await renderForm();
      failPasswordWith(fetchMock, { message: 'Current password is incorrect' });

      await fillAndSubmit(user, 'OldPass123', 'NewPass456');
      expect(
        await screen.findByText('Current password is incorrect')
      ).toBeVisible();

      await user.type(screen.getByLabelText('Current Password'), 'x');
      expect(
        screen.queryByText('Current password is incorrect')
      ).not.toBeInTheDocument();
    });

    it('clears a client-side validation error when the new password is edited', async () => {
      const { user } = await renderForm();

      await fillAndSubmit(user, 'OldPass123', 'alllowercase1');
      expect(
        await screen.findAllByText(
          'Password must contain at least one uppercase letter'
        )
      ).not.toHaveLength(0);

      await user.clear(screen.getByLabelText('New Password'));
      await user.type(screen.getByLabelText('New Password'), 'Valid1234');
      expect(
        screen.queryByRole('button', { name: 'Update Password' })
      ).toBeEnabled();
      // Neither the submit error nor a stale hint survives a valid password.
      expect(
        screen.queryByText(
          'Password must contain at least one uppercase letter'
        )
      ).not.toBeInTheDocument();
    });

    it('never labels a password that the submit check rejects as Strong', async () => {
      const { user } = await renderForm();
      const newPassword = screen.getByLabelText('New Password');

      // 14 chars with a symbol and a digit, but no uppercase letter: used to score "Strong".
      await user.type(newPassword, 'abcdefghijkl1!');
      expect(screen.getByText('Weak')).toBeVisible();
      expect(screen.queryByText('Strong')).not.toBeInTheDocument();
      expect(
        screen.getByText('Password must contain at least one uppercase letter')
      ).toBeVisible();

      await user.clear(newPassword);
      await user.type(newPassword, 'ABCDEFGHIJKL1!');
      expect(screen.getByText('Weak')).toBeVisible();
      expect(
        screen.getByText('Password must contain at least one lowercase letter')
      ).toBeVisible();

      await user.clear(newPassword);
      await user.type(newPassword, 'Abcdefghijkl!!');
      expect(screen.getByText('Weak')).toBeVisible();
      expect(
        screen.getByText('Password must contain at least one number')
      ).toBeVisible();
    });

    it('shows Strong, with no requirement hint, once every rule is met', async () => {
      const { user } = await renderForm();

      await user.type(screen.getByLabelText('New Password'), 'Abcdefghijk1!');

      expect(screen.getByText('Strong')).toBeVisible();
      expect(
        screen.queryByText(/Password must contain at least one/)
      ).not.toBeInTheDocument();
    });
  });
});
