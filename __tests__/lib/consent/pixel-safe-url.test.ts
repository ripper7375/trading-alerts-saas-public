/**
 * TA-T3: the Pixel sends the page address and the referrer to Meta, so it stays away from any URL
 * that carries a token, an address or an account page.
 */
import { isPixelSafeUrl } from '@/lib/consent/paths';

it.each([
  ['/', ''],
  ['/pricing', ''],
  ['/th/pricing', ''],
  ['/terminal-ads', '?utm_source=meta&fbclid=IwAR1&ad_id=123'],
  ['/register', '?ref=PARTNER10'],
  ['/login', '?from=terminal-ads&callbackUrl=%2Fterminal'],
  ['/settings/billing', ''],
  // The callback redirects here with an outcome word only: nothing sensitive.
  ['/settings/billing', '?trial=started'],
  ['/settings/accounts-help', ''],
  ['/checkout', '?plan=pro&billing=monthly'],
])('allows %s %s', (pathname, search) => {
  expect(isPixelSafeUrl(pathname, search)).toBe(true);
});

it.each([
  ['/admin', ''],
  ['/admin/users/abc', ''],
  ['/verify-email', ''],
  ['/verify-email/pending', ''],
  ['/reset-password', ''],
  ['/th/reset-password', ''],
  ['/forgot-password', ''],
  ['/verify-2fa', ''],
  // Who lands here is a person with a suspended account: not something to tell Meta.
  ['/account-suspended', ''],
  ['/th/account-suspended', ''],
  ['/settings/account', ''],
  ['/settings/account/delete/confirm', ''],
  // WP-B1b: LINE returns to the trial callback with `code` and `state` in the URL.
  ['/api/trial/no-card/line/callback', '?code=abc&state=def'],
  // WP-B2: an order reference is a payment identifier.
  ['/checkout/transfer/DT23456789AB', ''],
  ['/th/checkout/transfer', ''],
  // The private offer page carries the offer id in its path.
  ['/offers/clx9offerid0001', ''],
  ['/th/offers/clx9offerid0001', ''],
  ['/th/api/trial/no-card/line/callback', ''],
  // Reseller M2: the pass page is opened from a link that can carry the pass code.
  // Remittance Agent M4b: a payment order, and the agent area (order references).
  ['/pay/local', ''],
  ['/pay/local', '?country=PH&src=FB'],
  ['/th/pay/local', ''],
  ['/remittance/agent', ''],
  ['/remittance/agent/orders/RMT-PH-20270105-ABCD2345', ''],
  ['/redeem', ''],
  ['/redeem', '?code=DAVIN-TON-ABCDEFGHJK'],
  ['/th/redeem', ''],
  ['/th/redeem', '?code=DAVIN-TON-ABCDEFGHJK'],
  // View Bonus v2 M3: Google returns to the YouTube callback with `code` and `state` in the URL.
  ['/api/reseller/integrations/youtube/callback', '?code=abc&state=def'],
  ['/api/reseller/integrations/youtube/callback', ''],
  // Reseller M6d: a buyer's handle lookup on the public directory stays with us.
  ['/reseller/directory', ''],
  ['/reseller/directory', '?q=%40tony&country=TH'],
  ['/th/reseller/directory', '?q=tony'],
  // A value that smuggles a code= (a callback URL back to a coded link) is refused too.
  ['/login', '?callbackUrl=%2Fredeem%3Fcode%3DDAVIN-TON-ABCDEFGHJK'],
  ['/login', '?token=abc'],
  // UB-5b: a refused sign-up returns here with its support reference.
  ['/login', '?error=SIGNUP_BLOCKED&signup_ref=SB-ABC123'],
  ['/register', '?email=jane%40example.com'],
  ['/checkout/return', '?payment_id=D-123'],
  ['/checkout/return', '?paymentId=D-123'],
  ['/upgrade/success', '?session_id=cs_test_1'],
  ['/login', '?callbackUrl=%2Fsettings%2Fx%3Ftoken%3Dabc'],
  ['/', '?utm_term=jane%40example.com'],
  ['/', '?Token=abc'],
  ['/', '?code=oauth&state=xyz'],
])('refuses %s %s', (pathname, search) => {
  expect(isPixelSafeUrl(pathname, search)).toBe(false);
});
