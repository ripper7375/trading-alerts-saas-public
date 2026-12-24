/**
 * The ways into the currency index services (Currency & Gold Index widget,
 * XAUX vs USDX chart, 28-Pair Screener, Currency Index Comparison PRO).
 *
 * Closed unless `NEXT_PUBLIC_CURRENCY_INDEX_ENTRY_ENABLED` is exactly `true`.
 * This hides links and widgets only: the pages and their APIs keep working, so
 * opening the entrances again is setting the variable and redeploying. The
 * value is read at build time in the browser bundle.
 *
 * @module lib/features/currency-index-entry
 */
export function isCurrencyIndexEntryOpen(): boolean {
  return process.env['NEXT_PUBLIC_CURRENCY_INDEX_ENTRY_ENABLED'] === 'true';
}
