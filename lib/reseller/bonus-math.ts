/**
 * The View Bonus arithmetic (Clause 5.2), in INTEGER CENTS, for the admin console's live preview
 * and the tests. It is a mirror of `money-service/src/reseller/reseller-bonus.service.ts`
 * (`computeBonusCents`), which is the only code that decides a payable amount; this copy never
 * pays anything. A USD string is read digit by digit: no `parseFloat`, no float USD product.
 *
 *   bonus = min(floor(verifiedOrganicViews / 1000) * rateCents, capCents)
 *
 * Pure: no I/O, no clock.
 */

/** `'5.00'` / `'5'` / `'0.07'` -> cents, or null for anything that is not a plain USD amount. */
export function usdStringToCents(value: string): number | null {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return null;
  const dollars = Number(match[1]);
  const cents = Number((match[2] ?? '').padEnd(2, '0'));
  return dollars * 100 + cents;
}

/** `1234` -> `'12.34'`. */
export function centsToUsdString(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function computeBonusCents(input: {
  verifiedOrganicViews: number;
  rateCents: number;
  capCents: number;
}): number {
  if (
    !Number.isInteger(input.verifiedOrganicViews) ||
    input.verifiedOrganicViews < 0
  ) {
    throw new RangeError('verifiedOrganicViews must be a non-negative integer');
  }
  const fullThousands = Math.floor(input.verifiedOrganicViews / 1000);
  return Math.min(fullThousands * input.rateCents, input.capCents);
}

/**
 * The preview an admin sees before a decision: the bonus for the entered views, or null when the
 * views are not a whole number or the stamped rate / cap are unreadable. Rate and cap are the
 * claim's own stamped USD strings (never a constant).
 */
export function previewBonusUsd(input: {
  verifiedOrganicViews: string;
  ratePer1kUsd: string;
  capUsd: string;
}): string | null {
  const views = /^\d{1,10}$/.test(input.verifiedOrganicViews.trim())
    ? Number(input.verifiedOrganicViews.trim())
    : null;
  const rateCents = usdStringToCents(input.ratePer1kUsd);
  const capCents = usdStringToCents(input.capUsd);
  if (views === null || rateCents === null || capCents === null) return null;
  return centsToUsdString(
    computeBonusCents({ verifiedOrganicViews: views, rateCents, capCents })
  );
}
