/**
 * /privacy names what a free sample redemption records and deletes (order T2c-1).
 */
import { render, screen } from '@testing-library/react';

jest.mock('@/lib/i18n/server-translator', () => ({
  getServerTranslator: async () => (key: string, fallback?: string) =>
    fallback ?? key,
}));
jest.mock('@/lib/reseller/config', () => ({
  isResellerReviewsEnabled: async () => false,
}));
jest.mock('@/components/consent/cookie-settings-trigger', () => ({
  CookieSettingsTrigger: () => null,
}));
jest.mock('@/components/legal/business-contact', () => ({
  BusinessContact: () => null,
}));

import PrivacyPage from '@/app/(marketing)/privacy/page';

describe('privacy: what a free sample redemption records', () => {
  it('names each thing, how long, and what is kept', async () => {
    render(await PrivacyPage());

    expect(
      screen.getByText(
        'When you redeem a free PRO sample we record a cookie we set on your device; a one-way digest of your time zone, browser language, screen size, pixel ratio and colour depth, processor count, approximate memory, platform, touch support and graphics card name; your operating system family and country; and a one-way digest of your IP address and network. We use them only to limit free periods to one per person and to prevent abuse, and we delete the digests and the operating system family after 90 days. We also keep a one-way digest of your email address, which is not deleted after 90 days, so that each address gets one free sample.'
      )
    ).toBeInTheDocument();
  });
});
