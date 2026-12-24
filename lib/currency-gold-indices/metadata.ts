/**
 * Display copy for the 9 Lane 4 indices (Hero widget + tooltips).
 *
 * Deliberately NOT translated here -- these are the literal English source
 * strings this app's own convention uses directly as `t()` keys (see
 * lib/i18n/dictionaries/en-US.json's identity-mapped entries). The widget
 * calls t(entry.name) / t(entry.definition) / t(entry.tradingEdge) at render
 * time, so a dictionary with no translation for a given language degrades to
 * this English text rather than breaking.
 *
 * Content per the architecture doc's own tooltip dictionary (section 8).
 *
 * @module lib/currency-gold-indices/metadata
 */

export interface CurrencyGoldIndexMetadata {
  name: string;
  definition: string;
  tradingEdge: string;
}

export const CURRENCY_GOLD_INDEX_METADATA: Record<
  string,
  CurrencyGoldIndexMetadata
> = {
  XAUX: {
    name: 'Gold Index',
    definition:
      'Measures pure intrinsic gold purchasing power against an equally weighted basket of gold priced in 5 major currencies (USD, EUR, JPY, GBP, AUD).',
    tradingEdge:
      'Shows whether gold is moving against several currencies at once or mainly against the US Dollar.',
  },
  USDX: {
    name: 'USD Index',
    definition:
      'Equal-weighted US Dollar Index against EUR, JPY, GBP, AUD, NZD, CAD, and CHF. Free from the 57.6% Euro concentration bias of the legacy ICE DXY.',
    tradingEdge:
      'Shows broad US Dollar strength. Compare it with XAUX to see how much of a gold price move reflects the Dollar.',
  },
  EURX: {
    name: 'EUR Index',
    definition:
      'Broad-spectrum Euro valuation against the other 7 global currencies.',
    tradingEdge: 'Reflects broad Euro strength and European market conditions.',
  },
  JPYX: {
    name: 'JPY Index',
    definition: 'Broad Yen valuation tracking global Carry Trade sentiment.',
    tradingEdge:
      'Reflects broad Japanese Yen strength, often watched as a measure of risk sentiment.',
  },
  GBPX: {
    name: 'GBP Index',
    definition:
      'Equal-weighted British Pound valuation reflecting European high-beta capital flows.',
    tradingEdge:
      'Reflects broad British Pound strength, most active during London sessions.',
  },
  AUDX: {
    name: 'AUD Index',
    definition:
      'The leading commodity currency index, heavily tied to raw material exports and Chinese industrial demand.',
    tradingEdge:
      'Reflects broad Australian Dollar strength, a commodity-linked currency.',
  },
  NZDX: {
    name: 'NZD Index',
    definition:
      'High-beta global trade barometer sensitive to worldwide economic expansion and dairy/commodity cycles.',
    tradingEdge:
      'Reflects broad New Zealand Dollar strength, most active during Asian sessions.',
  },
  CADX: {
    name: 'CAD Index',
    definition: 'Energy and oil-correlated North American currency index.',
    tradingEdge:
      'Reflects broad Canadian Dollar strength, which is linked to energy prices.',
  },
  CHFX: {
    name: 'CHF Index',
    definition: 'European safe-haven and banking capital benchmark.',
    tradingEdge:
      'Reflects broad Swiss Franc strength, often watched during periods of market stress.',
  },
};
