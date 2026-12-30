/**
 * /terms states the rule a free sample may be ended under (order T2b).
 */
import { render, screen } from '@testing-library/react';

jest.mock('@/lib/billing/public-config', () => ({
  seedPublicConfig: async () => ({ source: 'fallback', publicPlans: [] }),
}));
jest.mock('@/lib/i18n/server-translator', () => ({
  getServerTranslator: async () => (key: string, fallback?: string) =>
    fallback ?? key,
}));

import TermsPage from '@/app/(marketing)/terms/page';

describe('terms: one free PRO period per person', () => {
  it('states the rule and what happens to an additional one', async () => {
    render(await TermsPage());

    expect(
      screen.getByText(
        'One free PRO period (trial or sample) is available per person, across all accounts. We may end an additional free period; the account then continues on the Free plan. Accounts opened to obtain further free periods may be suspended.'
      )
    ).toBeInTheDocument();
  });
});
