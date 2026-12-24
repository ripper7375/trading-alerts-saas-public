/**
 * The "finish activating your code" prompt is mounted site-wide, so it reaches
 * a new user wherever their first sign-in lands.
 */

import { render, screen } from '@testing-library/react';

import { Providers } from '@/app/providers';
import { PENDING_CODE_STORAGE_KEY } from '@/lib/reseller/pending-code';

jest.mock('next-auth/react', () => ({
  __esModule: true,
  SessionProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  useSession: () => ({
    data: { user: { id: 'u1' } },
    status: 'authenticated',
  }),
}));

jest.mock('@/app/actions/appearance', () => ({
  __esModule: true,
  saveAppearanceAction: jest.fn(),
}));

jest.mock('@/components/chat-widget/chat-context', () => ({
  __esModule: true,
  SupportChatProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
jest.mock('@/components/chat-widget/floating-chat-trigger', () => ({
  __esModule: true,
  FloatingChatTrigger: () => null,
}));
jest.mock('@/components/chat-widget/support-chat-widget', () => ({
  __esModule: true,
  SupportChatWidget: () => null,
}));

jest.mock('next/navigation', () => ({
  usePathname: () => '/free',
  useSearchParams: () => new URLSearchParams(''),
}));

beforeEach(() => {
  window.localStorage.clear();
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    addListener: jest.fn(),
    removeListener: jest.fn(),
  }));
  global.fetch = jest.fn(() =>
    Promise.reject(new Error('offline'))
  ) as unknown as typeof fetch;
});

it('asks a signed-in visitor with a waiting code to finish', async () => {
  window.localStorage.setItem(
    PENDING_CODE_STORAGE_KEY,
    JSON.stringify({ code: 'FREE-TON-ABCDEFGHJK', savedAt: Date.now() })
  );
  render(
    <Providers>
      <p>page</p>
    </Providers>
  );
  expect(
    await screen.findByRole('link', { name: 'Activate code' })
  ).toHaveAttribute('href', '/redeem');
});
