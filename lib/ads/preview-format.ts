import { splitMinutesSeconds } from '@/lib/ads/preview-clock';

/**
 * Fills `{name}` placeholders of a dictionary text. A placeholder without a value is left as it is,
 * so a missing variable shows up in review rather than as an empty gap.
 */
export function fillTemplate(
  template: string,
  values: Record<string, string | number>
): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name)
      ? String(values[name])
      : match
  );
}

function numberFormat(
  language: string,
  options?: Intl.NumberFormatOptions
): Intl.NumberFormat {
  try {
    return new Intl.NumberFormat(language, options);
  } catch {
    return new Intl.NumberFormat('en', options);
  }
}

/** A whole number with the language's digits (`٤` in Arabic, `4` in English). */
export function formatCount(language: string, value: number): string {
  return numberFormat(language, { useGrouping: false }).format(value);
}

/**
 * `M:SS` for a number of seconds, with the language's digits and tabular layout: `4:32`, `0:07`, and
 * `٤:٣٢` in Arabic. The colon stays a plain `:` in every language.
 */
export function formatClock(language: string, totalSeconds: number): string {
  const { minutes, seconds } = splitMinutesSeconds(totalSeconds);
  const twoDigits = numberFormat(language, {
    minimumIntegerDigits: 2,
    useGrouping: false,
  });
  return `${formatCount(language, minutes)}:${twoDigits.format(seconds)}`;
}
