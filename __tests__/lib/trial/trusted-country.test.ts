/**
 * @jest-environment node
 */

/**
 * WP-B1: the country the server may rely on. Only the header the hosting
 * platform sets itself, `x-vercel-ip-country`, counts. `cf-ipcountry` and
 * `x-country-code` are headers a client can send (the existing
 * `detectCountry` trusts them for locale hints; the trial must not).
 */

import { isThailand, trustedCountry } from '@/lib/trial/trusted-country';

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

describe('trustedCountry', () => {
  it('reads x-vercel-ip-country', () => {
    expect(trustedCountry(headers({ 'x-vercel-ip-country': 'TH' }))).toBe('TH');
  });

  it('upper-cases it', () => {
    expect(trustedCountry(headers({ 'x-vercel-ip-country': 'th' }))).toBe('TH');
  });

  it.each([
    ['cf-ipcountry', 'TH'],
    ['x-country-code', 'TH'],
    ['x-forwarded-for', '1.2.3.4'],
    ['accept-language', 'th-TH'],
  ])('ignores %s', (name, value) => {
    expect(trustedCountry(headers({ [name]: value }))).toBeNull();
  });

  it('a spoofed header cannot override the platform header', () => {
    expect(
      trustedCountry(
        headers({
          'x-vercel-ip-country': 'US',
          'cf-ipcountry': 'TH',
          'x-country-code': 'TH',
        })
      )
    ).toBe('US');
  });

  it.each(['', 'T', 'THA', 'T1', 'XX', '12', 'T H'])(
    'refuses the value %p',
    (value) => {
      expect(
        trustedCountry(headers({ 'x-vercel-ip-country': value }))
      ).toBeNull();
    }
  );

  it('no headers means no country', () => {
    expect(trustedCountry(headers({}))).toBeNull();
    expect(trustedCountry(undefined)).toBeNull();
  });
});

describe('isThailand', () => {
  it('is true only for a trusted TH', () => {
    expect(isThailand(headers({ 'x-vercel-ip-country': 'TH' }))).toBe(true);
    expect(isThailand(headers({ 'x-vercel-ip-country': 'MY' }))).toBe(false);
    expect(isThailand(headers({ 'cf-ipcountry': 'TH' }))).toBe(false);
    expect(isThailand(headers({ 'x-country-code': 'TH' }))).toBe(false);
    expect(isThailand(undefined)).toBe(false);
  });
});
