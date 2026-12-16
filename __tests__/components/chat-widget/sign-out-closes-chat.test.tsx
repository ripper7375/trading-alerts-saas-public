/**
 * WS-23 (D-25): every sign-out control closes the support-chat socket, before the
 * session itself is ended.
 */
import React from 'react';
import {
  render,
  renderHook,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react';

import LoginPage from '@/app/(auth)/login/page';
import TwoFactorVerificationPage from '@/app/(auth)/verify-2fa/page';
import AffiliateNav from '@/components/affiliate/affiliate-nav';
import { ChatSidebar } from '@/components/chat-sidebar';
import AppHeader from '@/components/layout/app-header';
import { useAuth } from '@/hooks/use-auth';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

const mockDisconnect = jest.fn();
jest.mock('@/lib/socket-client', () => ({
  __esModule: true,
  chatSocketManager: { disconnect: () => mockDisconnect() },
}));

const mockSignOut = jest.fn(async () => undefined);
const mockUser = { id: 'user-1', name: 'Trader One', tier: 'PRO' };
jest.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'authenticated', data: { user: mockUser } }),
  signIn: jest.fn(),
  signOut: () => mockSignOut(),
  getSession: jest.fn(async () => ({ user: mockUser })),
}));

let mockBridge = false;
jest.mock('@/lib/auth/auth-bridge-flag', () => ({
  isAuthBridgeEnabled: () => mockBridge,
}));

jest.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

// the menus are flat here, so their items can be clicked directly
jest.mock('@/components/ui/dropdown-menu', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuLabel: Pass,
    DropdownMenuTrigger: Pass,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: ({
      children,
      onClick,
    }: {
      children?: React.ReactNode;
      onClick?: () => void;
    }) => <div onClick={onClick}>{children}</div>,
  };
});

jest.mock('@/components/chat/thread-list', () => ({
  ThreadList: () => <div />,
}));
jest.mock('@/components/chat/demo-source', () => ({
  useDemo: () => null,
}));
jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({ programVisible: false }),
}));
jest.mock('@/components/auth/login-form', () => ({
  __esModule: true,
  default: () => <div />,
}));
jest.mock('@/components/ads/terminal-ads-login-banner', () => ({
  TerminalAdsLoginBanner: () => null,
}));

const originalFetch = global.fetch;
const mockFetch = jest.fn(async () => new Response('{}', { status: 200 }));

beforeEach(() => {
  mockBridge = false;
  mockDisconnect.mockClear();
  mockSignOut.mockClear();
  mockFetch.mockClear();
  global.fetch = mockFetch as unknown as typeof fetch;
  localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify(defaultPreferences));
  // jsdom reports the full-page navigation these handlers end with as an error
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterAll(() => {
  global.fetch = originalFetch;
});

const controls: Array<[string, () => React.ReactElement, RegExp]> = [
  ['the app header', () => <AppHeader />, /^log out$/i],
  ['the chat sidebar', () => <ChatSidebar />, /^log out$/i],
  ['the affiliate navigation', () => <AffiliateNav />, /log ?out|sign out/i],
  ['the login page', () => <LoginPage />, /^sign out$/i],
  ['the 2FA page', () => <TwoFactorVerificationPage />, /^sign out$/i],
];

describe('signing out closes the support-chat socket', () => {
  it.each(controls)('from %s', async (_name, element, label) => {
    render(<LocaleProvider>{element()}</LocaleProvider>);

    fireEvent.click(await screen.findByText(label));

    await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect(mockDisconnect.mock.invocationCallOrder[0]).toBeLessThan(
      mockSignOut.mock.invocationCallOrder[0]!
    );
  });

  it.each(controls)(
    'from %s before the bridge logout request',
    async (_name, element, label) => {
      mockBridge = true;
      render(<LocaleProvider>{element()}</LocaleProvider>);

      fireEvent.click(await screen.findByText(label));

      await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
      const logout = mockFetch.mock.calls.findIndex(
        (call: unknown[]) => call[0] === '/api/auth/token-logout'
      );
      expect(logout).toBeGreaterThanOrEqual(0);
      expect(mockDisconnect.mock.invocationCallOrder[0]).toBeLessThan(
        mockFetch.mock.invocationCallOrder[logout]!
      );
    }
  );

  it('from useAuth().logout()', async () => {
    const { result } = renderHook(() => useAuth());

    await act(() => result.current.logout());

    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect(mockDisconnect.mock.invocationCallOrder[0]).toBeLessThan(
      mockSignOut.mock.invocationCallOrder[0]!
    );
  });
});
