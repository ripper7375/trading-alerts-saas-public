/**
 * Mexico and Chile are Spanish-speaking countries with their own currency. A
 * Spanish visitor with no country of their own must still be priced in euros
 * (PRIMARY_COUNTRY_FOR_LANGUAGE['es'] = 'eu'), not in MXN or CLP.
 *
 * @module __tests__/lib/i18n/spanish-euro-regression.test
 */

import { render } from '@testing-library/react';

import { LocaleProvider, useLocale } from '@/lib/context/locale-context';
import { SUPPORTED_COUNTRIES } from '@/lib/country-config';
import {
  currencyForLanguage,
  preferencesForCountryPrefix,
  preferencesForLanguage,
  resolvePreferences,
} from '@/lib/i18n/locale-resolver';

const SPANISH_EURO = {
  countryCode: 'EU',
  language: 'es',
  currency: 'EUR',
  timezone: 'Europe/Madrid',
};

describe('Spanish visitors keep the euro', () => {
  it('has Spanish-speaking countries that would otherwise win', () => {
    expect(
      Object.values(SUPPORTED_COUNTRIES)
        .filter((c) => c.language === 'es')
        .map((c) => c.currency)
    ).toEqual(['MXN', 'CLP']);
  });

  it('resolves the language to the Eurozone', () => {
    expect(preferencesForLanguage('es')).toMatchObject(SPANISH_EURO);
    expect(currencyForLanguage('es')).toBe('EUR');
  });

  it('resolves a Spanish cookie to euros', () => {
    expect(resolvePreferences({ cookieLanguage: 'es' })).toMatchObject({
      language: 'es',
      currency: 'EUR',
    });
  });

  // The browser's language never picks a currency: the IP country does.
  it.each([
    ['Spain', 'ES', 'EUR'],
    ['an unmapped country', 'MX', 'USD'],
  ])(
    'gives a Spanish (es-MX) browser in %s its region currency',
    (_name, geoCountry, currency) => {
      expect(
        resolvePreferences({
          geoCountry,
          acceptLanguage: 'es-MX,es;q=0.9',
        })
      ).toMatchObject({ language: 'es', currency });
    }
  );

  it('gives LocaleProvider euros for initialLocale="es"', () => {
    const seen: string[] = [];
    function Probe(): null {
      seen.push(useLocale().currency);
      return null;
    }
    render(
      <LocaleProvider initialLocale="es">
        <Probe />
      </LocaleProvider>
    );
    expect(seen[0]).toBe('EUR');
  });

  it.each([
    ['mx', 'MXN'],
    ['cl', 'CLP'],
    ['ph', 'PHP'],
  ])('prices the /%s country prefix in %s', (prefix, currency) => {
    expect(preferencesForCountryPrefix(prefix)).toMatchObject({ currency });
  });
});
