/**
 * Prices are quoted without tax. Every place a visitor can start a purchase
 * says so, in their language.
 */

import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';

import { render, screen } from '@testing-library/react';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
  }),
}));

import { TaxExcludedNote } from '@/components/pricing/tax-excluded-note';

const ROOT = resolve(__dirname, '../../..');
const KEY = 'pricing.tax_excluded';
const ENGLISH =
  'Prices exclude taxes. Where we are required to collect tax in your country, it is added at checkout.';

describe('TaxExcludedNote', () => {
  it('says that tax is not in the price and when it is added', () => {
    render(<TaxExcludedNote />);

    expect(screen.getByText(ENGLISH)).toBeInTheDocument();
  });

  const dictionaries = resolve(ROOT, 'lib/i18n/dictionaries');
  it.each(readdirSync(dictionaries))('is worded in %s', (file) => {
    const dictionary = JSON.parse(
      readFileSync(resolve(dictionaries, file), 'utf8')
    ) as Record<string, string>;

    if (file.startsWith('en-')) expect(dictionary[KEY]).toBe(ENGLISH);
    else {
      expect(dictionary[KEY]).toBeTruthy();
      expect(dictionary[KEY]).not.toBe(ENGLISH);
    }
  });

  it.each([
    'components/landing/landing-pricing.tsx',
    'components/pricing/tier-comparison.tsx',
    'components/ads/post-preview-comparison-modal.tsx',
    'components/ui/pro-upgrade-modal.tsx',
    'components/dashboard/upgrade-prompt.tsx',
    'components/payments/provider-checkout.tsx',
    'components/transfer/transfer-plan-picker.tsx',
    'app/settings/billing/change-plan/page.tsx',
    'components/auth/register-form.tsx',
  ])('is shown by %s, which quotes a price', (file) => {
    expect(readFileSync(resolve(ROOT, file), 'utf8')).toContain(
      '<TaxExcludedNote'
    );
  });
});
