/**
 * The buyer's waiting claims (claim on redeem): nothing when there are none, and each state in its
 * own words with a time only when one can honestly be given. `fetch` is stubbed.
 */

import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { WaitingClaims } from '@/components/reseller/waiting-claim-banner';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

// The provider reads the stored preferences only once it knows the path. Without this it ignores
// them and formats in the machine's zone, which is UTC on CI.
jest.mock('next/navigation', () => ({ usePathname: () => '/redeem' }));

let fetchMock: jest.Mock;

const claim = (over: Record<string, unknown> = {}) => ({
  codeId: 'code-1',
  codeLast4: 'GHJK',
  state: 'AWAITING_PAYMENT',
  expectedAt: '2026-12-26T03:00:00.000Z',
  payBy: '2026-12-26T02:00:00.000Z',
  seller: null,
  ...over,
});

function answer(body: unknown, ok = true): void {
  fetchMock.mockResolvedValue({
    ok,
    status: ok ? 200 : 401,
    json: async () => body,
  });
}

const onActivated = jest.fn();
const mount = () =>
  render(
    <LocaleProvider>
      <WaitingClaims onActivated={onActivated} />
    </LocaleProvider>
  );

beforeEach(() => {
  window.localStorage.setItem(
    LOCALE_STORAGE_KEY,
    JSON.stringify({
      countryCode: 'TH',
      language: 'en-US',
      timezone: 'Asia/Bangkok',
      timezoneSetByUser: true,
      dateFormat: 'MDY',
      timeFormat: '24h',
      currency: 'USD',
    })
  );
  fetchMock = jest.fn();
  onActivated.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => window.localStorage.clear());

describe('WaitingClaims', () => {
  it('leaves for the plan page when the visit activated a claim', async () => {
    answer({ claims: [], activated: 1 });
    mount();
    await waitFor(() => expect(onActivated).toHaveBeenCalledTimes(1));
  });

  it('stays when nothing was activated', async () => {
    answer({ claims: [claim()], activated: 0 });
    mount();
    await screen.findByTestId('claim-waiting');
    expect(onActivated).not.toHaveBeenCalled();
  });

  it.each([
    ['no claims', { claims: [] }, true],
    ['a refusal', { error: 'Unauthorized' }, false],
    ['an unexpected body', {}, true],
  ])('renders nothing for %s', async (_l, body, ok) => {
    answer(body, ok);
    const { container } = mount();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('asks the reseller to pay, with both times in the buyer zone', async () => {
    answer({ claims: [claim()] });
    mount();
    const card = await screen.findByTestId('claim-waiting');
    expect(card).toHaveTextContent('Code ending GHJK');
    expect(card).toHaveTextContent(
      /Your reseller has not paid yet\. If they pay before 12\/26\/2026,? 09:00, activation is about 12\/26\/2026,? 10:00\./
    );
  });

  it.each([
    ['DELAYED', 'Still being checked. This is taking longer than usual.'],
    [
      'BLOCKED',
      'Your code is paid but could not be activated. Enter it again when your current plan has ended.',
    ],
  ])('says what %s means, with no time', async (state, text) => {
    answer({ claims: [claim({ state, expectedAt: null, payBy: null })] });
    mount();
    const card = await screen.findByTestId('claim-waiting');
    expect(card).toHaveTextContent(text);
    expect(card).not.toHaveTextContent('2026');
  });

  it('warns for a cancelled claim and offers a report by id', async () => {
    answer({
      claims: [claim({ state: 'CLOSED', expectedAt: null, payBy: null })],
    });
    mount();
    const warning = await screen.findByTestId('redeem-warning');
    expect(warning).toHaveTextContent('Code cancelled');
    expect(
      screen.getByRole('button', { name: 'Send report' })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('claim-waiting')).toBeNull();
  });
});
