/**
 * @jest-environment node
 */

/**
 * WP-B2: the order reference the customer types or reads back. Short,
 * unambiguous (no 0/O, 1/I/L), unguessable.
 */

import {
  newOrderReference,
  isOrderReference,
} from '@/lib/transfer/order-reference';

describe('newOrderReference', () => {
  it('is DT plus ten characters from an unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) {
      expect(newOrderReference()).toMatch(/^DT[2-9A-HJKMNP-Z]{10}$/);
    }
  });

  it('does not repeat in a thousand draws', () => {
    const seen = new Set(
      Array.from({ length: 1000 }, () => newOrderReference())
    );
    expect(seen.size).toBe(1000);
  });
});

describe('isOrderReference', () => {
  it('accepts what newOrderReference makes', () => {
    expect(isOrderReference(newOrderReference())).toBe(true);
  });

  it.each([
    '',
    'DT',
    'dt2345678901',
    'DT0OO1IIL999',
    'DT23456789012',
    'XX2345678901',
    42,
    null,
  ])('refuses %p', (value) => {
    expect(isOrderReference(value)).toBe(false);
  });
});
