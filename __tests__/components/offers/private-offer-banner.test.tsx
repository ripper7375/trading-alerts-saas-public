/**
 * The "Privilege offer" bar across the top of /free: a private one-month PRO offer made for this
 * account, with a link to the offer page. The bar only points; the page checks the offer.
 */
import fs from 'fs';
import path from 'path';

import { fireEvent, render, screen } from '@testing-library/react';

const dictionary = JSON.parse(
  fs
    .readFileSync(
      path.join(process.cwd(), 'lib/i18n/dictionaries/en-US.json'),
      'utf8'
    )
    .replace(/^﻿/, '')
) as Record<string, string>;

const mockCurrency = 'USD';
jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => dictionary[key] ?? fallback ?? key,
    formatCurrency: (usd: number) => `THB ${(usd * 36).toFixed(0)}`,
    formatDate: (value: Date) => `DATE(${new Date(value).toISOString()})`,
    currency: mockCurrency,
    language: 'en-US',
  }),
}));

import { PrivateOfferBanner } from '@/components/offers/private-offer-banner';
import { formatOfferUsd } from '@/components/offers/offer-price';

describe('formatOfferUsd', () => {
  it.each([
    [20, 'US$20'],
    [19.5, 'US$19.50'],
    [24.99, 'US$24.99'],
  ])('%p reads %p', (price, text) => {
    expect(formatOfferUsd(price)).toBe(text);
  });
});

describe('PrivateOfferBanner', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('says "Privilege offer", names the monthly price and links to the offer page', () => {
    render(<PrivateOfferBanner offer={{ id: 'offer 1/x', priceUsd: 20 }} />);

    const bar = screen.getByTestId('private-offer-banner');
    expect(bar).toHaveTextContent('Privilege offer');
    expect(bar).toHaveTextContent('PRO at US$20 a month');
    expect(bar).toHaveTextContent('billed monthly until you cancel');
    const link = screen.getByRole('link', { name: 'See your offer' });
    // the id is path-encoded, so it can never break out of /offers/
    expect(link).toHaveAttribute('href', '/offers/offer%201%2Fx');
  });

  it('can be closed for the session, and stays closed on a remount', () => {
    const { unmount } = render(
      <PrivateOfferBanner offer={{ id: 'offer-1', priceUsd: 20 }} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('private-offer-banner')).toBeNull();
    unmount();

    render(<PrivateOfferBanner offer={{ id: 'offer-1', priceUsd: 20 }} />);
    expect(screen.queryByTestId('private-offer-banner')).toBeNull();
  });

  it('a different offer is not closed by an earlier dismissal', () => {
    window.sessionStorage.setItem('offer-bar-dismissed:offer-1', '1');
    render(<PrivateOfferBanner offer={{ id: 'offer-2', priceUsd: 20 }} />);
    expect(screen.getByTestId('private-offer-banner')).toBeInTheDocument();
  });
});
