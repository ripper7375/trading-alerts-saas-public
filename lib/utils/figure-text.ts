/**
 * A business figure as text: `—` while it is unknown, never a stand-in number.
 *
 * @module lib/utils/figure-text
 */
export function figureText(value: number): string {
  return Number.isFinite(value) ? String(value) : '—';
}
