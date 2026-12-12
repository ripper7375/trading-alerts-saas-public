/**
 * The offer price as the card is charged it, in USD: `US$20`, `US$19.50`.
 * Whole dollars carry no decimals, so the bar and the page read the same.
 */
export function formatOfferUsd(priceUsd: number): string {
  const text = Number.isInteger(priceUsd)
    ? String(priceUsd)
    : priceUsd.toFixed(2);
  return `US$${text}`;
}
