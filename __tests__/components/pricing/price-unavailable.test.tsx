/**
 * When SystemConfig cannot be read, a price reads as unknown: no stand-in
 * number reaches the screen.
 *
 * @module __tests__/components/pricing/price-unavailable.test
 */

import { render, screen } from '@testing-library/react';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({ t: (_key: string, fallback?: string) => fallback }),
}));

import { PriceUnavailableNote } from '@/components/pricing/price-unavailable-note';
import { formatChargedAmount } from '@/lib/billing/invoice-amounts';
import { formatCurrencyAmount } from '@/lib/country-config';
import { figureText } from '@/lib/utils/figure-text';

describe('an unknown price', () => {
  it('is printed as a dash by every formatter', () => {
    expect(formatCurrencyAmount(Number.NaN, { currency: 'USD' })).toBe('—');
    expect(formatCurrencyAmount(Number.NaN, { currency: 'THB' })).toBe('—');
    expect(formatChargedAmount(Number.NaN, 'USD', 'en-US')).toBe('—');
    expect(figureText(Number.NaN)).toBe('—');
  });

  it('leaves a known price as it was', () => {
    expect(
      formatCurrencyAmount(80, { currency: 'USD', language: 'en-US' })
    ).toBe('$80.00');
    expect(figureText(0)).toBe('0');
  });

  it('is said in words under the plans', () => {
    render(<PriceUnavailableNote price={Number.NaN} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Prices are temporarily unavailable'
    );
  });

  it('shows nothing while the price is known', () => {
    const { container } = render(<PriceUnavailableNote price={80} />);
    expect(container).toBeEmptyDOMElement();
  });
});
