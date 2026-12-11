/**
 * @jest-environment node
 */

/**
 * WP-B1: `TH_TRANSFER_ENABLED` switches the Thai no-card trial and bank
 * transfer on. Exact value `true`, like `PRICING_V2_ENABLED`; anything else
 * (unset, `1`, `TRUE`, ` true`) is off, so a typo can never open a payment path.
 * Read by the monolith only: the money-service job that ends a trial runs
 * whatever the flag says, so switching the flag off never strands a trial.
 */

import { isThTransferEnabled } from '@/lib/trial/th-transfer-flag';

describe('isThTransferEnabled', () => {
  it('is on only for the exact value true', () => {
    expect(isThTransferEnabled({ TH_TRANSFER_ENABLED: 'true' })).toBe(true);
  });

  it.each([
    undefined,
    '',
    'false',
    '1',
    'TRUE',
    'True',
    ' true',
    'true ',
    'yes',
  ])('is off for %p', (value) => {
    expect(isThTransferEnabled({ TH_TRANSFER_ENABLED: value })).toBe(false);
  });

  it('reads process.env by default', () => {
    const original = process.env['TH_TRANSFER_ENABLED'];
    process.env['TH_TRANSFER_ENABLED'] = 'true';
    expect(isThTransferEnabled()).toBe(true);
    delete process.env['TH_TRANSFER_ENABLED'];
    expect(isThTransferEnabled()).toBe(false);
    if (original !== undefined) process.env['TH_TRANSFER_ENABLED'] = original;
  });
});
