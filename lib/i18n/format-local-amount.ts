/** Format an already denominated market amount without subscription FX conversion. */
export function formatLocalGoldAmount(
  value: number,
  currency: string,
  language: string,
  signed = false
): string {
  return new Intl.NumberFormat(language === 'pt' ? 'pt-PT' : language, {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }).format(value);
}

export function formatLocalGoldPercent(
  value: number,
  language: string
): string {
  return new Intl.NumberFormat(language === 'pt' ? 'pt-PT' : language, {
    style: 'percent',
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
    signDisplay: 'exceptZero',
  }).format(value / 100);
}

/**
 * An amount a customer has to type into a banking app, already in `currency`: Latin digits in every
 * language, whole units where the quote was whole, cents otherwise.
 */
export function formatPayableAmount(
  amount: string,
  currency: string,
  language: string
): string {
  const decimals = amount.includes('.') ? 2 : 0;
  const number = new Intl.NumberFormat(
    `${language === 'pt' ? 'pt-PT' : language}-u-nu-latn`,
    { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
  ).format(Number(amount));
  return `${number} ${currency}`;
}
