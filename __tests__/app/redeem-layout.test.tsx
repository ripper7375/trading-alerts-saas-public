/**
 * `/redeem` sits outside the `(marketing)` route group, so it must bring the
 * site header itself.
 *
 * @module __tests__/app/redeem-layout.test
 */

import { render, screen } from '@testing-library/react';

jest.mock('@/lib/appearance/server-appearance', () => ({
  getServerAppearance: () =>
    Promise.resolve({
      accent: 'gold',
      chartUpColor: '#0f0',
      chartDownColor: '#f00',
      gridOpacity: 50,
    }),
}));
jest.mock('@/components/marketing/marketing-navbar', () => ({
  MarketingNavbar: () => <header data-testid="marketing-navbar" />,
}));

import RedeemLayout from '@/app/redeem/layout';

describe('/redeem layout', () => {
  it('shows the site header above the page', async () => {
    render(await RedeemLayout({ children: <p>page body</p> }));

    const navbar = screen.getByTestId('marketing-navbar');
    const body = screen.getByText('page body');
    expect(
      navbar.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});
