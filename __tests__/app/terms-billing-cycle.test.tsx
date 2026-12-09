/**
 * /terms names the billing cycles that are actually sold (WP-A3): every four
 * months or every year while PRICING_V2_ENABLED is on, monthly or annual
 * otherwise. The page is a server component, so it reads the flag itself.
 */
import { render, screen } from '@testing-library/react';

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
