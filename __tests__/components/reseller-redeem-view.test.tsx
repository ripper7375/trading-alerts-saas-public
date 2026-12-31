/**
 * The /redeem page view (Reseller M2, free samples M2): a code in `?code=` is
 * moved to localStorage for 24 hours and removed from the address bar, never
 * reaches `callbackUrl`, the success card shows the days and a localised date,
 * and every refusal has its own words. Nothing shows a price.
 */

// The buyer's problem cases have their own test file and their own request.
jest.mock('@/components/reseller/problem-case-card', () => ({
  ProblemCases: () => null,
}));

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import {
  PENDING_CODE_STORAGE_KEY,
  PENDING_CODE_TTL_MS,
  RedeemView,
  formatTypedCode,
  looksLikeSampleCode,
} from '@/components/reseller/redeem-view';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';
import { SAMPLE_CONSENT_VERSION } from '@/lib/sample-code/consent';

const mockUpdate = jest.fn();
jest.mock('next-auth/react', () => ({
  useSession: () => ({
    data: { user: { id: 'u1', tier: 'FREE' } },
    status: 'authenticated',
    update: (...a: unknown[]) => mockUpdate(...a),
  }),
}));

const mockDigest = jest.fn();
jest.mock('@/lib/sample-code/device-traits-client', () => ({
  deviceTraitsDigest: (...a: unknown[]) => mockDigest(...a),
}));

const CODE = 'DAVIN-TON-ABCDEFGHJK';
const SAMPLE = 'FREE-TON-ABCDEFGHJK';
let fetchMock: jest.Mock;

function keepCode(code: string, savedAt: number = Date.now()): void {
  window.localStorage.setItem(
    PENDING_CODE_STORAGE_KEY,
    JSON.stringify({ code, savedAt })
  );
}

function keptCode(): string | null {
  const raw = window.localStorage.getItem(PENDING_CODE_STORAGE_KEY);
  return raw === null ? null : (JSON.parse(raw) as { code: string }).code;
}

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
  window.localStorage.clear();
  setPrefs();
  window.history.replaceState({}, '', '/redeem');
  mockUpdate.mockResolvedValue(undefined);
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
});

/** The tick a free sample needs before it can be sent. */
function agree(): void {
  fireEvent.click(screen.getByRole('checkbox'));
}

describe('?code= handling (C-05)', () => {
  it('keeps the code in localStorage with the time, and removes it from the address bar', async () => {
    window.history.replaceState({}, '', `/redeem?code=${CODE.toLowerCase()}`);
    const before = Date.now();
    mount(true);
    await waitFor(() => expect(keptCode()).toBe(CODE));
    const { savedAt } = JSON.parse(
      window.localStorage.getItem(PENDING_CODE_STORAGE_KEY)!
    ) as { savedAt: number };
    expect(savedAt).toBeGreaterThanOrEqual(before);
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

  it('takes a code from the #code= fragment and clears it at once', async () => {
    window.history.replaceState({}, '', `/redeem#code=${SAMPLE}`);
    mount(true);
    await waitFor(() => expect(keptCode()).toBe(SAMPLE));
    expect(window.location.hash).toBe('');
  });

  it('fills the box from a waiting code once signed in, and asks to finish', async () => {
    keepCode(CODE);
    mount(true);
    expect(await screen.findByDisplayValue(CODE)).toBeInTheDocument();
    expect(screen.getByTestId('redeem-pending')).toHaveTextContent(
      'Your code is waiting. Finish activating it below.'
    );
  });

  it.each([
    ['expired', () => keepCode(CODE, Date.now() - PENDING_CODE_TTL_MS)],
    ['dated in the future', () => keepCode(CODE, Date.now() + 60_000)],
    [
      'not JSON',
      () => window.localStorage.setItem(PENDING_CODE_STORAGE_KEY, CODE),
    ],
    [
      'JSON of another shape',
      () => window.localStorage.setItem(PENDING_CODE_STORAGE_KEY, 'null'),
    ],
  ])('silently drops a waiting code that is %s', async (_name, plant) => {
    plant();
    mount(true);
    await waitFor(() =>
      expect(window.localStorage.getItem(PENDING_CODE_STORAGE_KEY)).toBeNull()
    );
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.queryByTestId('redeem-pending')).toBeNull();
    expect(screen.queryByTestId('redeem-error')).toBeNull();
  });

  it('keeps a code for just under 24 hours', async () => {
    keepCode(CODE, Date.now() - PENDING_CODE_TTL_MS + 60_000);
    mount(true);
    expect(await screen.findByDisplayValue(CODE)).toBeInTheDocument();
  });

  it('logged out: Create Account comes back to /redeem', async () => {
    const { container } = mount(false);
    await screen.findByTestId('redeem-signed-out');
    expect(
      Array.from(container.querySelectorAll('a')).map((a) =>
        a.getAttribute('href')
      )
    ).toContain('/register?callbackUrl=%2Fredeem');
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
    expect(keptCode()).toBe(CODE);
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
    keepCode(CODE);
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
    expect(keptCode()).toBeNull();
    expect(screen.queryByTestId('redeem-carried-days')).toBeNull();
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

describe('free sample codes (§11.3)', () => {
  const NOTICE =
    'Free PRO sample. No card needed. Do not pay anyone for this code.';

  async function type(value: string): Promise<void> {
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value },
    });
  }

  it.each([['FREE-'], ['free-ton'], ['ＦＲＥＥ‑'], ['FR\u200bEE–']])(
    'reads %p as a sample code',
    (typed) => {
      expect(looksLikeSampleCode(formatTypedCode(typed))).toBe(true);
    }
  );

  it.each([['DAVIN-TON'], ['FREE'], ['']])(
    'does not read %p as a sample code',
    (typed) => {
      expect(looksLikeSampleCode(typed)).toBe(false);
    }
  );

  it('uses neutral words and placeholder for both kinds of code', async () => {
    mount(true);
    expect(await screen.findByRole('textbox')).toHaveAttribute(
      'placeholder',
      'XXXX-XXX-XXXXXXXXXX'
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Activate your PRO code'
    );
    expect(document.body.textContent).not.toMatch(/reseller/i);
  });

  it('shows the free notice, with no day count, only for a FREE- code', async () => {
    mount(true);
    await type('davin-ton');
    expect(screen.queryByTestId('redeem-sample-notice')).toBeNull();
    await type('free-ton');
    const notice = screen.getByTestId('redeem-sample-notice');
    expect(notice).toHaveTextContent(NOTICE);
    expect(notice.textContent).not.toMatch(/\d/);
  });

  it('warns a signed-out visitor who arrived with a sample link, without showing the code', async () => {
    window.history.replaceState({}, '', `/redeem#code=${SAMPLE}`);
    const { container } = mount(false);
    expect(await screen.findByTestId('redeem-sample-notice')).toHaveTextContent(
      NOTICE
    );
    expect(container.innerHTML).not.toContain('FREE-TON');
  });

  it('on success says until when the free sample runs', async () => {
    answer(200, {
      ok: true,
      tier: 'PRO',
      expiresAt: '2026-12-29T12:00:00.000Z',
      durationDays: 7,
      stacked: false,
      kind: 'FREE_SAMPLE',
    });
    mount(true);
    await type(SAMPLE);
    agree();
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
    const card = await screen.findByTestId('redeem-success');
    expect(card).toHaveTextContent(
      'Your free PRO sample is active until 12/29/2026.'
    );
    expect(card).not.toHaveTextContent('days of PRO were added');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it('a paid pass redeemed on running days says how many were kept, with date and time', async () => {
    answer(200, {
      ok: true,
      tier: 'PRO',
      expiresAt: '2027-02-03T17:30:00.000Z',
      durationDays: 30,
      stacked: true,
      carriedDays: 5,
    });
    mount(true);
    await type(CODE);
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
    expect(await screen.findByTestId('redeem-carried-days')).toHaveTextContent(
      // the day and hour follow the viewer's timezone
      /^Days you still had: 5\. They were kept, and PRO now ends on 02\/0[34]\/2027 \d{1,2}:30 [AP]M\.$/
    );
  });

  it.each([
    [
      'SAMPLE_PROGRAM_DISABLED',
      503,
      'Free samples cannot be redeemed right now. Please try again later.',
    ],
    [
      'ALREADY_PRO',
      409,
      'Your account already has PRO, so a free sample cannot be added. The code was not used up.',
    ],
    [
      'FREE_TRIAL_ALREADY_USED',
      409,
      'You have already used your free PRO trial. The code was not used up. Ask your reseller for a PRO pass or choose a plan.',
    ],
    [
      'ACCOUNT_NOT_ELIGIBLE',
      409,
      'Free samples are for new accounts. The code was not used up.',
    ],
    [
      'SAMPLE_LIMIT_REACHED',
      429,
      'This sample cannot be redeemed right now. Contact your reseller.',
    ],
    [
      'SELF_REDEMPTION_FORBIDDEN',
      403,
      'You cannot redeem a code issued to your own partner account.',
    ],
  ])('shows its own words for %s', async (code, status, text) => {
    answer(status, { ok: false, code });
    mount(true);
    await type(SAMPLE);
    agree();
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
    expect(await screen.findByTestId('redeem-error')).toHaveTextContent(text);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});

describe('a dead code is not offered again (P-M2-1 F3)', () => {
  async function submitWaiting(): Promise<void> {
    mount(true);
    await screen.findByDisplayValue(CODE);
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
    await screen.findByTestId('redeem-error');
  }

  it.each([
    ['CODE_INVALID', 404],
    ['CODE_UNAVAILABLE', 410],
    ['CODE_ALREADY_REDEEMED', 409],
  ])('forgets the waiting code after %s', async (code, status) => {
    keepCode(CODE);
    answer(status, { ok: false, code });
    await submitWaiting();
    expect(keptCode()).toBeNull();
    expect(screen.queryByTestId('redeem-pending')).toBeNull();
  });

  // Nothing is wrong with the code itself: it can be tried again.
  it.each([
    ['CODE_NOT_ACTIVATED', 409],
    ['RATE_LIMITED', 429],
    ['SAMPLE_PROGRAM_DISABLED', 503],
    ['ALREADY_PRO', 409],
    ['REDEEM_FAILED', 500],
  ])('keeps the waiting code after %s', async (code, status) => {
    keepCode(CODE);
    answer(status, { ok: false, code });
    await submitWaiting();
    expect(keptCode()).toBe(CODE);
  });
});

describe('device traits for a free sample (only while the server collects)', () => {
  const DIGEST = 'ab'.repeat(32);

  async function submit(typed: string, collect?: boolean): Promise<unknown> {
    answer(429, { ok: false, code: 'SAMPLE_LIMIT_REACHED' });
    render(
      <LocaleProvider>
        <RedeemView signedIn collectDeviceTraits={collect} />
      </LocaleProvider>
    );
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value: typed },
    });
    expect(mockDigest).not.toHaveBeenCalled();
    if (looksLikeSampleCode(typed)) agree();
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
    await screen.findByTestId('redeem-error');
    const call = fetchMock.mock.calls.find(
      (c) => c[0] === '/api/reseller/redeem'
    ) as [string, { body: string }];
    return JSON.parse(call[1].body) as unknown;
  }

  beforeEach(() => {
    mockDigest.mockResolvedValue(DIGEST);
  });

  it.each([
    ['the check is not passed', undefined],
    ['the check is off', false],
  ])('computes and sends nothing when %s', async (_label, collect) => {
    expect(await submit(SAMPLE, collect)).toEqual({
      code: SAMPLE,
      consentVersion: SAMPLE_CONSENT_VERSION,
    });
    expect(mockDigest).not.toHaveBeenCalled();
  });

  it('computes and sends nothing for a paid pass code', async () => {
    expect(await submit(CODE, true)).toEqual({ code: CODE });
    expect(mockDigest).not.toHaveBeenCalled();
  });

  it('sends the digest with a sample code', async () => {
    expect(await submit(SAMPLE, true)).toEqual({
      code: SAMPLE,
      consentVersion: SAMPLE_CONSENT_VERSION,
      deviceTraits: DIGEST,
    });
    expect(mockDigest).toHaveBeenCalledTimes(1);
  });

  it('handles a browser that gives no digest', async () => {
    mockDigest.mockResolvedValue(null);
    expect(await submit(SAMPLE, true)).toEqual({
      code: SAMPLE,
      consentVersion: SAMPLE_CONSENT_VERSION,
    });
  });
});

describe('consent before a free sample (order T2c-1)', () => {
  const CONSENT =
    'I agree that DavinTrade collects information about my device and network to limit the free sample to one per person, as described in the Privacy Policy.';
  const button = (): HTMLElement =>
    screen.getByRole('button', { name: 'Activate PRO' });

  async function type(value: string): Promise<void> {
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value },
    });
  }

  function sentBody(): unknown {
    const [, init] = fetchMock.mock.calls.at(-1) as [string, { body: string }];
    return JSON.parse(init.body) as unknown;
  }

  it('asks for the tick only for a FREE- code, with the policy one click away', async () => {
    mount(true);
    await type(CODE);
    expect(screen.queryByRole('checkbox')).toBeNull();
    await type(SAMPLE);
    const box = screen.getByRole('checkbox');
    expect(box).not.toBeChecked();
    expect(box).toBeRequired();
    expect(document.querySelector(`label[for="${box.id}"]`)?.textContent).toBe(
      CONSENT
    );
    const policy = screen.getByRole('link', { name: 'Privacy Policy' });
    expect(policy).toHaveAttribute('href', '/privacy');
    // a new tab: the typed code is not lost
    expect(policy).toHaveAttribute('target', '_blank');
  });

  it('sends nothing and computes nothing until the box is ticked', async () => {
    answer(429, { ok: false, code: 'SAMPLE_LIMIT_REACHED' });
    render(
      <LocaleProvider>
        <RedeemView signedIn collectDeviceTraits />
      </LocaleProvider>
    );
    await type(SAMPLE);
    expect(button()).toBeDisabled();
    fireEvent.submit(screen.getByTestId('redeem-form'));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockDigest).not.toHaveBeenCalled();
    agree();
    expect(button()).toBeEnabled();
  });

  it('sends the version of the text that was agreed to', async () => {
    answer(429, { ok: false, code: 'SAMPLE_LIMIT_REACHED' });
    mount(true);
    await type(SAMPLE);
    agree();
    fireEvent.click(button());
    await screen.findByTestId('redeem-error');
    expect(sentBody()).toEqual({
      code: SAMPLE,
      consentVersion: SAMPLE_CONSENT_VERSION,
    });
  });

  it('sends a paid pass code as before, even after the box was ticked', async () => {
    answer(404, { ok: false, code: 'CODE_INVALID' });
    mount(true);
    await type(SAMPLE);
    agree();
    await type(CODE);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(button()).toBeEnabled();
    fireEvent.click(button());
    await screen.findByTestId('redeem-error');
    expect(sentBody()).toEqual({ code: CODE });
  });

  it('has its own words when the server asks for the tick', async () => {
    answer(400, { ok: false, code: 'CONSENT_REQUIRED' });
    mount(true);
    await type(SAMPLE);
    agree();
    fireEvent.click(button());
    expect(await screen.findByTestId('redeem-error')).toHaveTextContent(
      'Reload this page, tick the box to agree, then try again. The code was not used up.'
    );
  });
});

describe('bidi marks from a right-to-left app (P-M2-1)', () => {
  it.each([
    ['\u200eFREE-TON'],
    ['\u200fFR\u2066EE-TON'],
    ['\u2067free\u2069-ton'],
    ['\u2068\u200fFREE-'],
  ])('reads %p as a sample code', (typed) => {
    expect(looksLikeSampleCode(typed)).toBe(true);
  });
});

describe('warnings, the seller card and reports (claim on redeem)', () => {
  const seller = {
    partnerHandle: 'TON',
    country: 'TH',
    status: 'VERIFIED_ACTIVE',
    publicContactChannel: 'LINE',
    publicContactHandle: '@tonygold',
  };

  async function submit(
    status: number,
    body: Record<string, unknown>
  ): Promise<void> {
    answer(status, body);
    mount(true);
    const box = await screen.findByRole('textbox');
    fireEvent.change(box, { target: { value: 'davin-ton-abcdefghjk' } });
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
  }

  it('warns at once that an unknown code may be fake, and shows the named seller', async () => {
    await submit(404, { ok: false, code: 'CODE_INVALID', seller });
    const warning = await screen.findByTestId('redeem-warning');
    expect(warning).toHaveAttribute('role', 'alert');
    expect(warning).toHaveTextContent('Possible fake code');
    expect(warning).toHaveTextContent(
      `DavinTrade never issued this code: ${CODE}. Compare it character by character with what you received. If it matches, the code is fake. Do not pay this seller again.`
    );
    expect(warning).toHaveTextContent(
      'Contact this reseller only through the channel shown here. If you paid a different chat account, your seller was probably posing as them.'
    );
    expect(warning).toHaveTextContent('@tonygold');
    expect(
      screen.getByRole('link', { name: 'Contact support' })
    ).toHaveAttribute('href', 'mailto:support@davintrade.app');
    expect(screen.queryByTestId('redeem-error')).toBeNull();
    expect(document.body).not.toHaveTextContent('$');
  });

  it('says when no authorized reseller has the name in an unknown code', async () => {
    await submit(404, { ok: false, code: 'CODE_INVALID', seller: null });
    const warning = await screen.findByTestId('redeem-warning');
    expect(warning).toHaveTextContent('No authorized reseller has this name.');
    expect(
      screen.getByRole('link', { name: 'Search the Reseller Directory' })
    ).toHaveAttribute('href', '/reseller/directory');
  });

  it.each([
    [
      'CODE_UNAVAILABLE',
      410,
      'Code cancelled',
      'This code can no longer be used. Do not pay for it again. Contact your reseller for a replacement or a refund.',
    ],
    [
      'CODE_ALREADY_REDEEMED',
      409,
      'Code already used',
      'Another account used this code. Your seller may have sold it twice. Do not pay again. If that was your own other account, sign in with it.',
    ],
    [
      'CODE_CLAIMED_BY_ANOTHER',
      409,
      'Code already used',
      'Another account used this code.',
    ],
  ])(
    'warns for %s with the issuing reseller',
    async (code, status, title, text) => {
      await submit(status, { ok: false, code, seller });
      const warning = await screen.findByTestId('redeem-warning');
      expect(warning).toHaveTextContent(title);
      expect(warning).toHaveTextContent(text);
      expect(warning).toHaveTextContent('@tonygold');
      expect(warning).not.toHaveTextContent('posing as them');
      expect(
        screen.getByRole('button', { name: 'Send report' })
      ).toBeInTheDocument();
    }
  );

  it('shows the last contact of a reseller who is no longer authorized', async () => {
    await submit(410, {
      ok: false,
      code: 'CODE_UNAVAILABLE',
      seller: {
        partnerHandle: 'TON',
        country: 'TH',
        status: 'NO_LONGER_AUTHORIZED',
        formerContact: {
          publicContactChannel: 'LINE',
          publicContactHandle: '@tonyold',
        },
      },
    });
    const warning = await screen.findByTestId('redeem-warning');
    expect(warning).toHaveTextContent(
      'No longer authorized; contact only about a refund.'
    );
    expect(warning).toHaveTextContent('@tonyold');
  });

  it('gives a plain notice, not a warning, for a code this account already used', async () => {
    await submit(409, {
      ok: false,
      code: 'CODE_ALREADY_REDEEMED',
      mine: true,
    });
    expect(await screen.findByTestId('redeem-error')).toHaveTextContent(
      'You already used this code on this account.'
    );
    expect(screen.queryByTestId('redeem-warning')).toBeNull();
  });

  it('sends a report with the typed code', async () => {
    await submit(404, { ok: false, code: 'CODE_INVALID', seller: null });
    await screen.findByTestId('redeem-warning');
    answer(201, { reportId: 'rep-1' });
    fireEvent.change(screen.getByLabelText("Seller's name or chat handle"), {
      target: { value: '@scammer' },
    });
    fireEvent.change(screen.getByLabelText('Where did you deal with them?'), {
      target: { value: 'LINE' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(
      await screen.findByText('Thank you. DavinTrade will look into it.')
    ).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
    expect(url).toBe('/api/reseller/code-reports');
    expect(JSON.parse(init.body as string)).toEqual({
      rawCode: CODE,
      sellerContact: '@scammer',
      channel: 'LINE',
    });
  });

  it('shows the waiting screen for a registered code and forgets the typed code', async () => {
    keepCode(CODE);
    answer(200, {
      ok: true,
      state: 'WAITING',
      claim: {
        codeId: 'code-1',
        codeLast4: 'GHJK',
        state: 'CHECKING',
        expectedAt: '2026-12-26T03:00:00.000Z',
        payBy: null,
        seller,
      },
    });
    mount(true);
    await screen.findByDisplayValue(CODE);
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
    const waiting = await screen.findByTestId('claim-waiting');
    expect(waiting).toHaveTextContent(
      'Code registered, waiting for activation'
    );
    expect(waiting).toHaveTextContent('Payment is being checked.');
    expect(waiting).toHaveTextContent('@tonygold');
    expect(keptCode()).toBeNull();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('says when too many codes already wait', async () => {
    await submit(409, { ok: false, code: 'TOO_MANY_WAITING' });
    expect(await screen.findByTestId('redeem-error')).toHaveTextContent(
      'You already have the maximum number of codes waiting.'
    );
  });
});

describe('the invitation to rate (ratings and reviews)', () => {
  const HELD =
    'Did you buy this code from @TONY? Give up to 3 stars and say what happened. We check it before it is published.';
  const PLAIN = 'How was your reseller @TONY? Rate them to help other buyers.';
  const review = (held: boolean) => ({ partnerHandle: 'TONY', held });

  async function submit(
    status: number,
    body: Record<string, unknown>
  ): Promise<void> {
    answer(status, body);
    mount(true);
    fireEvent.change(await screen.findByRole('textbox'), {
      target: { value: CODE },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
  }

  const rateLink = () =>
    expect(screen.getByRole('link', { name: 'Rate' })).toHaveAttribute(
      'href',
      '/reseller/directory/TONY'
    );

  it('shows in the success box without a reload', async () => {
    await submit(200, {
      ok: true,
      tier: 'PRO',
      expiresAt: '2027-01-15T12:00:00.000Z',
      durationDays: 30,
      review: review(false),
    });
    const box = await screen.findByTestId('redeem-success');
    expect(box).toHaveTextContent(PLAIN);
    rateLink();
  });

  it.each([
    ['with a warning', { seller: null }],
    ['with a plain error (claim switch off)', {}],
  ])('asks after a code that did not work, %s', async (_, extra) => {
    await submit(409, {
      ok: false,
      code: 'CODE_ALREADY_REDEEMED',
      review: review(true),
      ...extra,
    });
    expect(await screen.findByText(HELD)).toBeInTheDocument();
    rateLink();
  });

  it('asks on a registration that is already cancelled', async () => {
    await submit(200, {
      ok: true,
      state: 'WAITING',
      claim: {
        codeId: 'code-1',
        codeLast4: 'GHJK',
        state: 'CLOSED',
        expectedAt: null,
        payBy: null,
        seller: null,
      },
      review: review(false),
    });
    expect(await screen.findByText(PLAIN)).toBeInTheDocument();
  });

  it('shows nothing without an invitation', async () => {
    await submit(409, { ok: false, code: 'CODE_ALREADY_REDEEMED' });
    await screen.findByTestId('redeem-error');
    expect(screen.queryByRole('link', { name: 'Rate' })).toBeNull();
  });

  it.each([
    [true, 1],
    [undefined, 0],
  ])(
    'links the seller card to the reviews (%s)',
    async (hasReviewsPage, links) => {
      await submit(410, {
        ok: false,
        code: 'CODE_UNAVAILABLE',
        seller: {
          partnerHandle: 'TONY',
          country: 'TH',
          status: 'VERIFIED_ACTIVE',
          ...(hasReviewsPage && { hasReviewsPage }),
        },
      });
      await screen.findByTestId('redeem-warning');
      const found = screen.queryAllByRole('link', { name: 'See reviews' });
      expect(found).toHaveLength(links);
      if (links) {
        expect(found[0]).toHaveAttribute('href', '/reseller/directory/TONY');
      }
    }
  );
});
