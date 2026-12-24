/**
 * The "finish activating your code" prompt (free samples, M2 review F4): e-mail
 * sign-up and verification end on the workbench, not on /redeem, so the prompt
 * brings a new user back. Its link is the fixed path /redeem: no code and no
 * return parameter ever travels in a URL.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { PendingCodePrompt } from '@/components/reseller/pending-code-prompt';
import { RedeemView } from '@/components/reseller/redeem-view';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';
import {
  PENDING_CODE_STORAGE_KEY,
  PENDING_CODE_TTL_MS,
} from '@/lib/reseller/pending-code';

let mockStatus = 'authenticated';
let mockPathname = '/free';

jest.mock('next-auth/react', () => ({
  useSession: () => ({
    data: mockStatus === 'authenticated' ? { user: { id: 'u1' } } : null,
    status: mockStatus,
    update: jest.fn(),
  }),
}));

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

const SAMPLE = 'FREE-TON-ABCDEFGHJK';

function kept(): { code: string; savedAt: number } | null {
  const raw = window.localStorage.getItem(PENDING_CODE_STORAGE_KEY);
  return raw === null
    ? null
    : (JSON.parse(raw) as { code: string; savedAt: number });
}

function keep(code: string, savedAt: number = Date.now()): void {
  window.localStorage.setItem(
    PENDING_CODE_STORAGE_KEY,
    JSON.stringify({ code, savedAt })
  );
}

function mountPrompt() {
  return render(
    <LocaleProvider>
      <PendingCodePrompt />
    </LocaleProvider>
  );
}

function mountRedeem(signedIn: boolean) {
  return render(
    <LocaleProvider>
      <RedeemView signedIn={signedIn} />
    </LocaleProvider>
  );
}

const prompt = (): HTMLElement | null =>
  screen.queryByTestId('pending-code-prompt');

// jsdom cannot follow a link: stop the navigation, keep the click handlers.
const stayOnPage = (event: Event): void => event.preventDefault();
beforeAll(() => document.addEventListener('click', stayOnPage, true));
afterAll(() => document.removeEventListener('click', stayOnPage, true));

beforeEach(() => {
  mockStatus = 'authenticated';
  mockPathname = '/free';
  window.localStorage.clear();
  window.localStorage.setItem(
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
  window.history.replaceState({}, '', '/redeem');
});

describe('a new user who came from a code link', () => {
  it('is asked to finish on the workbench, and finds the code on /redeem', async () => {
    // Signed out on /redeem#code=...; then registers, verifies and signs in.
    window.history.replaceState({}, '', `/redeem#code=${SAMPLE}`);
    mockStatus = 'unauthenticated';
    const visit = mountRedeem(false);
    await waitFor(() => expect(kept()?.code).toBe(SAMPLE));
    fireEvent.click(screen.getByRole('link', { name: 'Create Account' }));
    visit.unmount();
    expect(kept()?.code).toBe(SAMPLE);

    // First sign-in lands on /free.
    mockStatus = 'authenticated';
    const workbench = mountPrompt();
    const link = await screen.findByRole('link', { name: 'Activate code' });
    expect(link).toHaveAttribute('href', '/redeem');
    expect(prompt()).toHaveTextContent('Finish activating your code.');
    expect(document.body.innerHTML).not.toContain('ABCDEFGHJK');
    workbench.unmount();

    mountRedeem(true);
    expect(await screen.findByRole('textbox')).toHaveValue(SAMPLE);
  });
});

describe('a new user who types the code after signing up', () => {
  // Sign In too: the login page's own "create account" link drops callbackUrl.
  it.each(['Create Account', 'Sign In'])(
    'is brought back after %s',
    async (name) => {
      mockStatus = 'unauthenticated';
      const visit = mountRedeem(false);
      fireEvent.click(screen.getByRole('link', { name }));
      visit.unmount();
      expect(kept()?.code).toBe('');

      mockStatus = 'authenticated';
      mountPrompt();
      expect(
        await screen.findByRole('link', { name: 'Activate code' })
      ).toHaveAttribute('href', '/redeem');
    }
  );

  it('is not asked again once they have reached /redeem signed in', async () => {
    keep('');
    mountRedeem(true);
    await waitFor(() => expect(kept()).toBeNull());
  });

  it('does not extend the life of a code that is already waiting', async () => {
    const savedAt = Date.now() - 60_000;
    keep(SAMPLE, savedAt);
    mockStatus = 'unauthenticated';
    mountRedeem(false);
    fireEvent.click(screen.getByRole('link', { name: 'Create Account' }));
    expect(kept()).toEqual({ code: SAMPLE, savedAt });
  });
});

describe('when the prompt stays away', () => {
  async function expectNone(): Promise<void> {
    mountPrompt();
    // Effects have run once the render has settled.
    await waitFor(() => expect(prompt()).toBeNull());
  }

  it('nothing is waiting', async () => {
    await expectNone();
  });

  it('the visitor is signed out', async () => {
    keep(SAMPLE);
    mockStatus = 'unauthenticated';
    await expectNone();
  });

  it.each(['/redeem', '/th/redeem'])('on %s itself', async (pathname) => {
    keep(SAMPLE);
    mockPathname = pathname;
    await expectNone();
  });

  it('the code is older than 24 hours', async () => {
    keep(SAMPLE, Date.now() - PENDING_CODE_TTL_MS - 1);
    await expectNone();
    expect(kept()).toBeNull();
  });
});

describe('dismissing the prompt', () => {
  it('hides it for good and keeps the code for /redeem', async () => {
    keep(SAMPLE);
    const first = mountPrompt();
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    expect(prompt()).toBeNull();
    first.unmount();

    const second = mountPrompt();
    await waitFor(() => expect(prompt()).toBeNull());
    second.unmount();

    mountRedeem(true);
    expect(await screen.findByRole('textbox')).toHaveValue(SAMPLE);
  });
});
