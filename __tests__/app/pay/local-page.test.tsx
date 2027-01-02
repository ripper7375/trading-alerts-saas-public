/**
 * `/pay/local` on the server (Remittance Agent M4b): what a visitor is shown before any ticket.
 * No agent is named or counted; Thailand under `DIRECT_ONLY` is sent to the direct checkout and is
 * never shown the monthly pass; a signed-out visitor keeps their choice through sign-in.
 */

import { render, screen } from '@testing-library/react';

import PayLocalPage from '@/app/pay/local/page';
import { GET as contextRoute } from '@/app/api/remittance/context/route';

const redirect = jest.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
jest.mock('next/navigation', () => ({
  redirect: (url: string) => redirect(url),
}));

let savedCookie: string | undefined;
jest.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'davin_remit_ctx' && savedCookie
        ? { value: savedCookie }
        : undefined,
  }),
  headers: async () => new Map([['x-vercel-ip-country', 'TH']]),
}));

let session: { user: { id: string } } | null;
jest.mock('@/lib/auth/session', () => ({
  getSession: async () => session,
}));

const transferAvailable = jest.fn();
jest.mock('@/lib/transfer/availability', () => ({
  isTransferAvailable: (input: unknown) => transferAvailable(input),
}));

const countries = jest.fn();
jest.mock('@/lib/remittance/countries', () => ({
  listRemittanceCountries: () => countries(),
}));

const settings = jest.fn();
jest.mock('@/lib/remittance/config', () => ({
  getRemittanceSettings: () => settings(),
}));

jest.mock('@/lib/i18n/server-translator', () => ({
  getServerLocaleTools: async () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
    language: 'en-US',
  }),
}));

jest.mock('@/components/remittance/local-payment', () => ({
  LocalPayment: (props: { countryCode: string; entrySource: string }) => (
    <div data-testid="local-payment">
      {props.countryCode} {props.entrySource}
    </div>
  ),
}));

const listing = (countryCode: string, over: object = {}) => ({
  countryCode,
  currencyCode: countryCode === 'TH' ? 'THB' : 'PHP',
  rails: ['GCASH'],
  confirmationSlaSeconds: 10_800,
  availability: 'AVAILABLE',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  savedCookie = undefined;
  session = { user: { id: 'u1' } };
  transferAvailable.mockResolvedValue(true);
  countries.mockResolvedValue({
    programEnabled: true,
    countries: [
      listing('PH'),
      listing('TH', {
        thailandRoutingMode: 'DIRECT_ONLY',
        availability: 'PAUSED',
      }),
    ],
  });
  settings.mockResolvedValue({
    monthlyRetailPriceUsd: { value: 20 },
    planDurationDays: { value: 30 },
  });
});

const show = async (params: Record<string, string> = {}) =>
  render(await PayLocalPage({ searchParams: Promise.resolve(params) }));

const NOTICE = /4-month or yearly plans/;

describe('the country list', () => {
  it('shows currency, rails and availability, and no agent', async () => {
    const { container } = await show();
    expect(screen.getByRole('link', { name: /Philippines/ })).toHaveAttribute(
      'href',
      '/pay/local?country=PH'
    );
    expect(container.textContent).toContain('PHP');
    expect(container.textContent).toContain('GCASH');
    expect(container.textContent).not.toMatch(/agent/i);
    // No price before a country is chosen: a Thai visitor must not read it.
    expect(container.textContent).not.toMatch(/\$\s?20/);
  });

  it('keeps the source in the country links', async () => {
    await show({ src: 'fb' });
    expect(screen.getByRole('link', { name: /Philippines/ })).toHaveAttribute(
      'href',
      '/pay/local?country=PH&src=FB'
    );
  });

  it.each([
    [{ programEnabled: false, countries: [] }],
    [{ programEnabled: true, countries: [] }],
  ])('says so when local payment is off', async (list) => {
    countries.mockResolvedValue(list);
    await show({ country: 'PH' });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Local payment is not available right now'
    );
    expect(screen.queryByTestId('local-payment')).toBeNull();
  });

  it('says so when the list cannot be read', async () => {
    countries.mockRejectedValue(new Error('db'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await show();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Local payment is not available right now'
    );
  });
});

describe('a chosen country', () => {
  it('shows the one pass with its price and length, and the payment panel', async () => {
    const { container } = await show({ country: 'ph', src: 'ig' });
    expect(container.textContent).toContain('PRO pass for 30 days: $20.00');
    expect(screen.getByTestId('local-payment')).toHaveTextContent('PH IG');
  });

  it('takes country and source from the cookie after sign-in', async () => {
    savedCookie = 'PH.TT';
    await show();
    expect(screen.getByTestId('local-payment')).toHaveTextContent('PH TT');
  });

  it('sells nothing while the price is unset', async () => {
    settings.mockResolvedValue({
      monthlyRetailPriceUsd: { value: null },
      planDurationDays: { value: 30 },
    });
    await show({ country: 'PH' });
    expect(screen.queryByTestId('local-payment')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Local payment is not available right now'
    );
  });

  it('a signed-out visitor signs in or registers through the context route', async () => {
    session = null;
    await show({ country: 'PH', src: 'fb' });
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/api/remittance/context?to=login&country=PH&src=FB'
    );
    expect(
      screen.getByRole('link', { name: 'Create an account' })
    ).toHaveAttribute(
      'href',
      '/api/remittance/context?to=register&country=PH&src=FB'
    );
    expect(screen.queryByTestId('local-payment')).toBeNull();
  });
});

describe('Thailand under DIRECT_ONLY', () => {
  it('goes to the direct checkout when a transfer is open to this visitor', async () => {
    await expect(show({ country: 'TH' })).rejects.toThrow(
      'NEXT_REDIRECT /checkout/transfer'
    );
    expect(transferAvailable).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1' })
    );
  });

  it('says plainly when it is not, with no monthly pass anywhere', async () => {
    transferAvailable.mockResolvedValue(false);
    const { container } = await show({ country: 'TH' });
    expect(redirect).not.toHaveBeenCalled();
    expect(container.textContent).toMatch(NOTICE);
    expect(container.textContent).toContain(
      'Direct PromptPay checkout is not available'
    );
    expect(container.textContent).not.toMatch(/\$|month(ly)? pass|30 days/);
    expect(screen.queryByTestId('local-payment')).toBeNull();
  });

  it('does not bounce a visitor who only has the cookie: they continue by choice', async () => {
    savedCookie = 'TH.';
    await show();
    expect(redirect).not.toHaveBeenCalled();
    expect(
      screen.getByRole('link', { name: 'Continue to PromptPay checkout' })
    ).toHaveAttribute('href', '/checkout/transfer');
  });

  it('asks a signed-out visitor to sign in, with the honest notice first', async () => {
    session = null;
    const { container } = await show({ country: 'TH' });
    expect(container.textContent).toMatch(NOTICE);
    expect(container.textContent).not.toMatch(/\$/);
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/api/remittance/context?to=login&country=TH'
    );
    expect(transferAvailable).not.toHaveBeenCalled();
  });

  it('sells like any country under HYBRID_OVERFLOW', async () => {
    countries.mockResolvedValue({
      programEnabled: true,
      countries: [listing('TH', { thailandRoutingMode: 'HYBRID_OVERFLOW' })],
    });
    await show({ country: 'TH' });
    expect(screen.getByTestId('local-payment')).toHaveTextContent('TH WEB');
  });
});

describe('GET /api/remittance/context', () => {
  const call = (query: string) =>
    contextRoute(
      Object.assign(
        new Request(
          `https://www.davintrade.app/api/remittance/context?${query}`
        ),
        {
          nextUrl: new URL(
            `https://www.davintrade.app/api/remittance/context?${query}`
          ),
        }
      ) as never
    );

  it('keeps the choice in an HttpOnly cookie and sends the visitor back after sign-in', async () => {
    const response = await call('to=register&country=ph&src=x');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(
      'https://www.davintrade.app/register?callbackUrl=%2Fpay%2Flocal%3Fcountry%3DPH'
    );
    const cookie = response.headers.get('set-cookie')!;
    expect(cookie).toContain('davin_remit_ctx=PH.X');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Max-Age=1800/);
  });

  it('never takes a destination from the request', async () => {
    const response = await call(
      'to=https://evil.example&country=//evil&callbackUrl=https://evil.example'
    );
    expect(response.headers.get('location')).toBe(
      'https://www.davintrade.app/login?callbackUrl=%2Fpay%2Flocal'
    );
  });
});
