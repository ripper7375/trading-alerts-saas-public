/**
 * /redeem asks a free sample code for the Cloudflare Turnstile challenge and
 * carries the token to the server, which decides. A paid pass code is not asked.
 */
// The buyer's problem cases have their own test file and their own request.
jest.mock('@/components/reseller/problem-case-card', () => ({
  ProblemCases: () => null,
}));

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { RedeemView } from '@/components/reseller/redeem-view';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';
import { SAMPLE_CONSENT_VERSION } from '@/lib/sample-code/consent';

import {
  TURNSTILE_TEST_SITE_KEY,
  installFakeTurnstile,
  setTurnstileSiteKey,
  uninstallFakeTurnstile,
  type FakeTurnstile,
} from '../helpers/fake-turnstile';

jest.mock('next-auth/react', () => ({
  useSession: () => ({
    data: { user: { id: 'u1', tier: 'FREE' } },
    status: 'authenticated',
    update: jest.fn(),
  }),
}));

const PASS = 'DAVIN-TON-ABCDEFGHJK';
const SAMPLE = 'FREE-TON-ABCDEFGHJK';
const savedKey = process.env['NEXT_PUBLIC_TURNSTILE_SITE_KEY'];
let fake: FakeTurnstile;
let fetchMock: jest.Mock;

function mount(): void {
  render(
    <LocaleProvider>
      <RedeemView signedIn />
    </LocaleProvider>
  );
}

async function typeCode(value: string): Promise<void> {
  fireEvent.change(await screen.findByRole('textbox'), { target: { value } });
}

const agree = (): void => {
  fireEvent.click(screen.getByRole('checkbox'));
};

const submitButton = (): HTMLElement =>
  screen.getByRole('button', { name: 'Activate PRO' });

const sentBody = (): unknown =>
  JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);

beforeEach(() => {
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
  uninstallFakeTurnstile();
  fake = installFakeTurnstile();
  setTurnstileSiteKey(TURNSTILE_TEST_SITE_KEY);
  fetchMock = jest.fn().mockResolvedValue({
    ok: false,
    status: 400,
    json: async () => ({ ok: false, code: 'TURNSTILE_FAILED' }),
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  uninstallFakeTurnstile();
});

afterAll(() => {
  setTurnstileSiteKey(savedKey);
});

describe('/redeem bot check', () => {
  it('asks a pass code for nothing', async () => {
    mount();
    await typeCode(PASS);
    expect(fake.widgets).toHaveLength(0);
    fireEvent.click(submitButton());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sentBody()).toEqual({ code: PASS });
  });

  it('waits for the challenge, sends its token with a sample code and starts a fresh one', async () => {
    mount();
    await typeCode(SAMPLE);
    agree();
    await waitFor(() => expect(fake.live()).toHaveLength(1));
    expect(submitButton()).toBeDisabled();

    fake.solve('tok-1');
    expect(submitButton()).toBeEnabled();
    fireEvent.click(submitButton());

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sentBody()).toEqual({
      code: SAMPLE,
      consentVersion: SAMPLE_CONSENT_VERSION,
      turnstileToken: 'tok-1',
    });
    expect(await screen.findByTestId('redeem-error')).toHaveTextContent(
      'Security check failed. Please try again.'
    );
    await waitFor(() => expect(fake.widgets).toHaveLength(2));
    expect(submitButton()).toBeDisabled();
  });

  it('sends a sample code as before when no challenge is configured', async () => {
    setTurnstileSiteKey(undefined);
    mount();
    await typeCode(SAMPLE);
    agree();
    fireEvent.click(submitButton());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(sentBody()).toEqual({
      code: SAMPLE,
      consentVersion: SAMPLE_CONSENT_VERSION,
    });
    expect(fake.widgets).toHaveLength(0);
  });
});
