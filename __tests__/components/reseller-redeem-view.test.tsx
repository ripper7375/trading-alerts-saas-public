/**
 * The /redeem page view (Reseller M2): a code in `?code=` is moved to
 * sessionStorage and removed from the address bar, never reaches
 * `callbackUrl`, the success card shows the days and a localised date, and every
 * refusal has its own words. Nothing shows a price.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import {
  PENDING_CODE_STORAGE_KEY,
  RedeemView,
  formatTypedCode,
} from '@/components/reseller/redeem-view';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

const mockUpdate = jest.fn();
jest.mock('next-auth/react', () => ({
  useSession: () => ({
    data: { user: { id: 'u1', tier: 'FREE' } },
    status: 'authenticated',
    update: (...a: unknown[]) => mockUpdate(...a),
  }),
}));

const CODE = 'DAVIN-TON-ABCDEFGHJK';
let fetchMock: jest.Mock;

function setPrefs(language = 'en-US'): void {
  window.localStorage.setItem(
    LOCALE_STORAGE_KEY,
    JSON.stringify({
      countryCode: 'US',
      language,
      timezone: 'America/New_York',
      dateFormat: 'MDY',
      timeFormat: '12h',
      currency: 'USD',
    })
  );
}

function mount(signedIn: boolean) {
  return render(
    <LocaleProvider>
      <RedeemView signedIn={signedIn} />
    </LocaleProvider>
  );
}

function answer(status: number, body: Record<string, unknown>): void {
  fetchMock.mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  setPrefs();
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/redeem');
  mockUpdate.mockResolvedValue(undefined);
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('?code= handling (C-05)', () => {
  it('moves the code to sessionStorage and removes it from the address bar', async () => {
    window.history.replaceState({}, '', `/redeem?code=${CODE.toLowerCase()}`);
    mount(true);
    await waitFor(() =>
      expect(window.sessionStorage.getItem(PENDING_CODE_STORAGE_KEY)).toBe(CODE)
    );
    expect(window.location.search).toBe('');
    expect(window.location.href).not.toContain('DAVIN');
    expect(window.location.href).not.toContain('davin-ton');
  });

  it('keeps the country prefix when it cleans the address', async () => {
    window.history.replaceState({}, '', `/th/redeem?code=${CODE}`);
    mount(true);
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(window.location.pathname).toBe('/th/redeem');
  });

  it('fills the box from a waiting code once signed in', async () => {
    window.sessionStorage.setItem(PENDING_CODE_STORAGE_KEY, CODE);
    mount(true);
    expect(await screen.findByDisplayValue(CODE)).toBeInTheDocument();
  });

  it('logged out: offers sign-in with callbackUrl=/redeem and no code anywhere', async () => {
    window.history.replaceState({}, '', `/redeem?code=${CODE}`);
    const { container } = mount(false);
    await screen.findByTestId('redeem-signed-out');
    const hrefs = Array.from(container.querySelectorAll('a')).map((a) =>
      a.getAttribute('href')
    );
    expect(hrefs).toContain('/login?callbackUrl=%2Fredeem');
    expect(container.innerHTML).not.toContain('DAVIN');
    expect(window.sessionStorage.getItem(PENDING_CODE_STORAGE_KEY)).toBe(CODE);
  });
});

describe('formatTypedCode', () => {
  it('uppercases and removes spaces', () => {
    expect(formatTypedCode(' davin-ton abc ')).toBe('DAVIN-TONABC');
  });
});

describe('redeeming', () => {
  async function typeAndSubmit(): Promise<void> {
    const box = await screen.findByRole('textbox');
    fireEvent.change(box, { target: { value: 'davin-ton-abcdefghjk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
  }

  it('posts the typed code (upper-cased) to the API', async () => {
    answer(200, {
      ok: true,
      tier: 'PRO',
      expiresAt: '2027-01-15T12:00:00.000Z',
      durationDays: 30,
      stacked: false,
    });
    mount(true);
    await typeAndSubmit();
    await screen.findByTestId('redeem-success');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/reseller/redeem',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ code: CODE }),
      })
    );
  });

  it('on success refreshes the session, shows the days and a localised date, clears the waiting code', async () => {
    window.sessionStorage.setItem(PENDING_CODE_STORAGE_KEY, CODE);
    answer(200, {
      ok: true,
      tier: 'PRO',
      expiresAt: '2027-01-15T12:00:00.000Z',
      durationDays: 30,
      stacked: false,
    });
    mount(true);
    await typeAndSubmit();
    const card = await screen.findByTestId('redeem-success');
    expect(card).toHaveTextContent(
      '30 days of PRO were added. Your pass is active until 01/15/2027.'
    );
    expect(card.textContent).not.toMatch(/\$/);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(PENDING_CODE_STORAGE_KEY)).toBeNull();
    expect(card.querySelector('a')).toHaveAttribute('href', '/dashboard');
  });

  it.each([
    ['CODE_INVALID', 404, 'This code is not valid or is no longer available.'],
    [
      'CODE_UNAVAILABLE',
      410,
      'This code is not valid or is no longer available.',
    ],
    [
      'CODE_NOT_ACTIVATED',
      409,
      'This code has not been activated yet. Please contact your reseller.',
    ],
    ['CODE_ALREADY_REDEEMED', 409, 'This code has already been used.'],
    [
      'LIVE_CARD_SUBSCRIPTION',
      409,
      'You have a card subscription. You can redeem a pass code once it has ended.',
    ],
    [
      'OTHER_PREPAID_PLAN_ACTIVE',
      409,
      'You already have an active prepaid plan. You can redeem a pass code once it has ended.',
    ],
    [
      'RATE_LIMITED',
      429,
      'Too many unsuccessful attempts. Please try again later.',
    ],
    [
      'RESELLER_PROGRAM_DISABLED',
      503,
      'Pass codes cannot be redeemed right now. Please try again later.',
    ],
    ['REDEEM_FAILED', 500, 'Something went wrong. Please try again.'],
  ])('shows its own words for %s', async (code, status, text) => {
    answer(status, { ok: false, code });
    mount(true);
    await typeAndSubmit();
    expect(await screen.findByTestId('redeem-error')).toHaveTextContent(text);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('MAX_STACK_EXCEEDED shows the earliest date', async () => {
    answer(409, {
      ok: false,
      code: 'MAX_STACK_EXCEEDED',
      earliestRedeemAt: '2026-12-21T12:00:00.000Z',
    });
    mount(true);
    await typeAndSubmit();
    expect(await screen.findByTestId('redeem-error')).toHaveTextContent(
      'You can hold at most 365 days of PRO. You can redeem this code again from 12/21/2026.'
    );
  });

  it('keeps the form usable after an error', async () => {
    answer(404, { ok: false, code: 'CODE_INVALID' });
    mount(true);
    await typeAndSubmit();
    await screen.findByTestId('redeem-error');
    expect(screen.getByRole('button', { name: 'Activate PRO' })).toBeEnabled();
  });

  it('survives a network failure', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    mount(true);
    await typeAndSubmit();
    expect(await screen.findByTestId('redeem-error')).toHaveTextContent(
      'Something went wrong. Please try again.'
    );
  });
});
