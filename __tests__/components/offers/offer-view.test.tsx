/**
 * The private offer page: it states the price and the renewal terms before any payment, opens
 * Stripe Checkout for THIS offer, and says only "not available" when the server found no offer.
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

let mockCurrency = 'USD';
jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => dictionary[key] ?? fallback ?? key,
    formatCurrency: (usd: number) => `THB ${(usd * 36).toFixed(0)}`,
    formatDate: (value: Date) => `DATE(${new Date(value).toISOString()})`,
    currency: mockCurrency,
    language: 'en-US',
  }),
}));

import { OfferView } from '@/components/offers/offer-view';

describe('OfferView', () => {
  const offer = {
    id: 'offer-1',
    priceUsd: 20,
    expiresAt: '2026-12-27T00:00:00.000Z',
  };
  const originalLocation = window.location;
  const assign = jest.fn();
  const mockFetch = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrency = 'USD';
    global.fetch = mockFetch;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, assign },
    });
  });

  afterAll(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
  });

  it('warns, before the button, that cancelling can lose the monthly plan', () => {
    render(<OfferView offer={offer} monthlyIsPrivate />);

    const notice = screen.getByTestId('offer-monthly-notice');
    expect(notice.textContent).toContain('not offered to the general public');
    expect(notice.textContent).toContain(
      'you may not be able to return to monthly billing'
    );
    expect(notice.textContent).toContain('every 4 months or every year');
    expect(notice.textContent).toContain(
      'before the period you have paid for ends'
    );
    expect(notice.textContent).toContain('Switching from monthly to yearly');
    expect(notice.textContent).toContain('If a monthly payment fails');
    expect(
      notice.compareDocumentPosition(screen.getByRole('button')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('does not claim the monthly plan is private while the public can buy it', () => {
    render(<OfferView offer={offer} monthlyIsPrivate={false} />);

    expect(screen.queryByTestId('offer-monthly-notice')).toBeNull();
  });

  it('states the price, the renewal terms and the expiry before any payment', () => {
    render(<OfferView offer={offer} monthlyIsPrivate />);

    expect(screen.getByTestId('offer-price')).toHaveTextContent(
      'US$20 a month'
    );
    const terms = screen.getByTestId('offer-terms');
    expect(terms).toHaveTextContent('charged US$20 today');
    expect(terms).toHaveTextContent('every month until you cancel');
    expect(terms).toHaveTextContent('does not include a free trial');
    expect(
      screen.getByText(/valid until DATE\(2026-12-27T00:00:00.000Z\)/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Subscribe for US$20 a month' })
    ).toBeInTheDocument();
  });

  it('shows the local approximation only when the viewer’s currency is not USD', () => {
    const { rerender } = render(<OfferView offer={offer} monthlyIsPrivate />);
    expect(screen.queryByText(/THB/)).toBeNull();
    mockCurrency = 'THB';
    rerender(<OfferView offer={{ ...offer }} />);
    expect(screen.getByText('≈ THB 720')).toBeInTheDocument();
  });

  it('opens Stripe Checkout for this offer id and nothing else', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://checkout.stripe.com/pay/cs_1' }),
    });
    render(<OfferView offer={offer} monthlyIsPrivate />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe for US$20 a month' })
    );

    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'https://checkout.stripe.com/pay/cs_1'
      )
    );
    expect(mockFetch).toHaveBeenCalledWith('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offerId: 'offer-1' }),
    });
  });

  it('says so, and stays on the page, when checkout cannot be opened', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      json: async () => ({ code: 'OFFER_NOT_AVAILABLE' }),
    });
    render(<OfferView offer={offer} monthlyIsPrivate />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Subscribe for US$20 a month' })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not open checkout'
    );
    expect(assign).not.toHaveBeenCalled();
  });

  it('says only "not available" when the server found no offer for this account', () => {
    render(<OfferView offer={null} monthlyIsPrivate />);

    expect(screen.getByTestId('offer-unavailable')).toHaveTextContent(
      'not available'
    );
    expect(screen.queryByTestId('offer-price')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Back to my workspace' })
    ).toHaveAttribute('href', '/free');
  });
});
