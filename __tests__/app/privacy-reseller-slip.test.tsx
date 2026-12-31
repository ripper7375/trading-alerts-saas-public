/**
 * /privacy says what happens to a payment slip attached to a reseller problem case. Each statement
 * is what `lib/reseller/problem-slips.ts` and `lib/reseller/retention.ts` do: keep them in step.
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

describe('privacy: the payment slip of a reseller problem case', () => {
  // Shown with the switch off too: a case opened before it was turned off keeps its slip.
  it('says who sees it, how long it is kept and what stays', async () => {
    render(await PrivacyPage());

    expect(
      screen.getByText(
        'If your reseller code does not work, you can upload an image of your payment slip at davintrade.app/redeem after you agree that we keep it. It may show your name and bank account details. We use it to review your case. Only DavinTrade admins can view it, and we record each view. You can replace it until you send your appeal. We delete the image 90 days after your case is closed, or about 90 days after you upload it if you never appeal. If you delete your account, we delete it too. We keep a one-way digest of the image, which is not deleted, so that we can recognise the same slip if it is sent again.'
      )
    ).toBeInTheDocument();
  });
});
