/**
 * The legal entity behind DavinTrade: the one place its name is written, so the
 * footer, the legal pages and the help page cannot disagree. The names are legal
 * names and are not translated.
 *
 * @module lib/legal/entity
 */

export const LEGAL_NAME = 'ดาวินเทรดแอป (DavinTrade App)';

export const PROPRIETOR = 'Mr. Dhapanart Kevalee';

/** The published business address and phone. Not translated. */
export const BUSINESS_ADDRESS =
  '6 Serivilla Alley 7, Nongbon, Prawet, Bangkok, Thailand';
export const BUSINESS_PHONE = '+66 94 792 5996';
export const BUSINESS_PHONE_HREF = 'tel:+66947925996';

/** "<legal name> — Thailand sole proprietorship · Proprietor: <name>" */
export function legalEntityLine(
  t: (key: string, fallback?: string) => string
): string {
  return `${LEGAL_NAME} — ${t(
    'legal.sole_proprietorship',
    'Thailand sole proprietorship'
  )} · ${t('legal.proprietor', 'Proprietor')}: ${PROPRIETOR}`;
}
