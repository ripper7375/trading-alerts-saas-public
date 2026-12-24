/**
 * /terms names the billing cycles that are actually sold (WP-A3): every four
 * months or every year while PRICING_V2_ENABLED is on, monthly or annual
 * otherwise. The page is a server component, so it reads the flag itself.
 */
import { render, screen } from '@testing-library/react';

jest.mock('@/lib/billing/public-config', () => ({
  seedPublicConfig: async () => ({ source: 'fallback', publicPlans: [] }),
}));
jest.mock('@/lib/i18n/server-translator', () => ({
  getServerTranslator: async () => (key: string) => key,
}));

import TermsPage from '@/app/(marketing)/terms/page';

describe('terms: billing cycles', () => {
  const saved = process.env['PRICING_V2_ENABLED'];
  afterEach(() => {
    if (saved === undefined) delete process.env['PRICING_V2_ENABLED'];
    else process.env['PRICING_V2_ENABLED'] = saved;
  });

  it('flag off: monthly or annual, as before', async () => {
    delete process.env['PRICING_V2_ENABLED'];
    render(await TermsPage());
    expect(
      screen.getByText(/recurring monthly or annual basis/)
    ).toBeInTheDocument();
  });

  it('flag on: every four months or every year, and no monthly claim', async () => {
    process.env['PRICING_V2_ENABLED'] = 'true';
    render(await TermsPage());
    const text = screen.getByText(/every four months or every year/);
    expect(text).toBeInTheDocument();
    expect(text.textContent).not.toMatch(/monthly/i);
  });
});

describe('terms: paying from Thailand (WP-B4)', () => {
  const saved = process.env['TH_TRANSFER_ENABLED'];
  afterEach(() => {
    if (saved === undefined) delete process.env['TH_TRANSFER_ENABLED'];
    else process.env['TH_TRANSFER_ENABLED'] = saved;
  });

  it('says nothing about bank transfer while the flag is off', async () => {
    delete process.env['TH_TRANSFER_ENABLED'];
    const { container } = render(await TermsPage());
    expect(container.textContent).not.toMatch(/PromptPay|LINE account/);
  });

  it('flag on: states the exception to Stripe and the trial without a card', async () => {
    process.env['TH_TRANSFER_ENABLED'] = 'true';
    render(await TermsPage());
    const transfer = screen.getByText(/may instead pay by bank transfer/);
    expect(transfer.textContent).toMatch(/does not renew automatically/);
    expect(transfer.textContent).toMatch(/not processed by Stripe/);
    expect(
      screen.getByText(/7-day free PRO trial without a payment card/)
    ).toBeInTheDocument();
  });
});
