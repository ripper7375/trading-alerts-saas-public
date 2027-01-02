/**
 * Where "Renew now" goes for each prepaid provider.
 *
 * @module __tests__/lib/billing/renew.test
 */

import { renewHrefFor } from '@/lib/billing/renew';

describe('renewHrefFor', () => {
  it('renews a remittance agent pass at /pay/local, with no plan or country', () => {
    expect(renewHrefFor('REMITTANCE_AGENT', 'MONTHLY', 'TH')).toBe(
      '/pay/local'
    );
  });

  it('renews a reseller pass with another code', () => {
    expect(renewHrefFor('RESELLER_CODE', 'MONTHLY', null)).toBe('/redeem');
  });

  it('renews every other prepaid plan through the checkout', () => {
    expect(renewHrefFor('DLOCAL', 'MONTHLY', 'TH')).toBe(
      '/checkout?plan=MONTHLY&renew=1&country=TH'
    );
  });
});
