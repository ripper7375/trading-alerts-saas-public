/**
 * WP-B1b: the no-card trial's three small surfaces, rendered with the real
 * English dictionary so the copy itself is checked.
 *
 *   NoCardTrialOffer   the "No card?" block under the card button; it renders
 *                      only when the server says the trial is available.
 *   TrialOutcomeNotice the message for `?trial=<outcome>` on the billing page.
 *   NoCardTrialBanner  "Your free trial ends on ..." for a PRO user with no
 *                      Subscription row.
 */
import fs from 'fs';
import path from 'path';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const dictionary = JSON.parse(
  fs
    .readFileSync(
      path.join(process.cwd(), 'lib/i18n/dictionaries/en-US.json'),
      'utf8'
    )
    .replace(/^﻿/, '')
) as Record<string, string>;

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => dictionary[key] ?? fallback ?? key,
    formatDate: (v: string) => `on:${v.slice(0, 10)}`,
  }),
}));

import {
  NoCardTrialBanner,
  NoCardTrialOffer,
  TrialOutcomeNotice,
} from '@/components/trial/no-card-trial';

const mockFetch = jest.fn();

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

beforeEach(() => {
  jest.clearAllMocks();
  window.history.replaceState({}, '', '/settings/billing');
  global.fetch = mockFetch as unknown as typeof fetch;
});

describe('NoCardTrialOffer', () => {
  it('renders nothing while the server has not said yes', async () => {
    mockFetch.mockResolvedValue(reply(200, { available: false }));
    const { container } = render(<NoCardTrialOffer navigate={jest.fn()} />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the question fails', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    const { container } = render(<NoCardTrialOffer navigate={jest.fn()} />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('asks the server, then shows the offer and its honest note', async () => {
    mockFetch.mockResolvedValue(reply(200, { available: true }));
    render(<NoCardTrialOffer navigate={jest.fn()} />);

    expect(
      await screen.findByRole('button', {
        name: dictionary['checkout.no_card_trial_cta'],
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(dictionary['checkout.no_card_trial_note']!)
    ).toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/trial/no-card',
      expect.objectContaining({ cache: 'no-store' })
    );
  });

  it('sends the visitor to the URL the server returns for LINE', async () => {
    mockFetch
      .mockResolvedValueOnce(reply(200, { available: true }))
      .mockResolvedValueOnce(
        reply(200, { url: 'https://access.line.me/oauth2/v2.1/authorize?x=1' })
      );
    const navigate = jest.fn();
    render(<NoCardTrialOffer navigate={navigate} />);

    fireEvent.click(
      await screen.findByRole('button', {
        name: dictionary['checkout.no_card_trial_cta'],
      })
    );

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(
        'https://access.line.me/oauth2/v2.1/authorize?x=1'
      )
    );
    expect(mockFetch).toHaveBeenLastCalledWith(
      '/api/trial/no-card/line/start',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('refuses to navigate anywhere but LINE, whatever the server says', async () => {
    mockFetch
      .mockResolvedValueOnce(reply(200, { available: true }))
      .mockResolvedValueOnce(reply(200, { url: 'https://evil.example.com/' }));
    const navigate = jest.fn();
    render(<NoCardTrialOffer navigate={navigate} />);

    fireEvent.click(
      await screen.findByRole('button', {
        name: dictionary['checkout.no_card_trial_cta'],
      })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      dictionary['billing.trial_error']!
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows the error and lets the visitor try again when the start fails', async () => {
    mockFetch
      .mockResolvedValueOnce(reply(200, { available: true }))
      .mockResolvedValueOnce(reply(404, { error: 'Not found' }));
    const navigate = jest.fn();
    render(<NoCardTrialOffer navigate={navigate} />);

    const button = await screen.findByRole('button', {
      name: dictionary['checkout.no_card_trial_cta'],
    });
    fireEvent.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      dictionary['billing.trial_error']!
    );
    expect(button).not.toBeDisabled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('disables the button while LINE is being opened, so it cannot start two flows', async () => {
    let resolveStart: (r: Response) => void = () => undefined;
    mockFetch
      .mockResolvedValueOnce(reply(200, { available: true }))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          resolveStart = resolve;
        })
      );
    render(<NoCardTrialOffer navigate={jest.fn()} />);

    const button = await screen.findByRole('button', {
      name: dictionary['checkout.no_card_trial_cta'],
    });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(mockFetch).toHaveBeenCalledTimes(2);

    resolveStart(reply(404, {}));
  });
});

describe('TrialOutcomeNotice', () => {
  it.each([
    ['started', 'billing.trial_started'],
    ['refused', 'billing.trial_refused'],
    ['cancelled', 'billing.trial_cancelled'],
    ['error', 'billing.trial_error'],
  ])('shows the %s message', (outcome, key) => {
    window.history.replaceState({}, '', `/settings/billing?trial=${outcome}`);
    render(<TrialOutcomeNotice />);
    expect(screen.getByRole('status')).toHaveTextContent(dictionary[key]!);
  });

  it.each([[''], ['unknown'], ['STARTED']])(
    'shows nothing for %p',
    (outcome) => {
      window.history.replaceState(
        {},
        '',
        outcome ? `/settings/billing?trial=${outcome}` : '/settings/billing'
      );
      const { container } = render(<TrialOutcomeNotice />);
      expect(container).toBeEmptyDOMElement();
    }
  );
});

describe('NoCardTrialBanner', () => {
  it('names the end date, through the locale formatter', () => {
    render(<NoCardTrialBanner endsAt="2026-12-18T10:00:00.000Z" />);
    expect(screen.getByRole('status')).toHaveTextContent(
      dictionary['billing.no_card_trial_active']!.replace(
        '{date}',
        'on:2026-12-18'
      )
    );
  });

  const hrefs = (): Array<string | null> =>
    screen.queryAllByRole('link').map((a) => a.getAttribute('href'));

  it('offers to redeem a pass or see the plans', () => {
    render(<NoCardTrialBanner endsAt="2026-12-18T10:00:00.000Z" />);
    expect(
      screen.getByRole('link', { name: 'Redeem a PRO pass code' })
    ).toHaveAttribute('href', '/redeem');
    expect(screen.getByRole('link', { name: 'See plans' })).toHaveAttribute(
      'href',
      '/pricing'
    );
    expect(screen.queryByTestId('trial-reseller-contact')).toBeNull();
  });

  it('offers nothing to press in the admin view of another user', () => {
    render(
      <NoCardTrialBanner
        endsAt="2026-12-18T10:00:00.000Z"
        showActions={false}
      />
    );
    expect(hrefs()).toEqual([]);
  });

  it("names a sample trial's reseller and their published contact", () => {
    render(
      <NoCardTrialBanner
        endsAt="2026-12-18T10:00:00.000Z"
        resellerContact={{
          displayName: 'Ton Trading',
          channel: 'TELEGRAM',
          handle: '@tontrading',
        }}
      />
    );
    expect(screen.getByTestId('trial-reseller-contact')).toHaveTextContent(
      'Your free sample came from Ton Trading. Ask them for a PRO pass. Telegram: @tontrading'
    );
  });

  it('shows the name alone when the listing has no chat contact', () => {
    render(
      <NoCardTrialBanner
        endsAt="2026-12-18T10:00:00.000Z"
        resellerContact={{
          displayName: 'Ton Trading',
          channel: null,
          handle: null,
        }}
      />
    );
    expect(screen.getByTestId('trial-reseller-contact').textContent).toBe(
      'Your free sample came from Ton Trading. Ask them for a PRO pass.'
    );
  });
});
