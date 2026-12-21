/**
 * Formatting helpers for the PRO countdown (design doc §4.11). Digits come
 * from `formatCount` and unit words from `Intl`, so Arabic, Thai and the
 * other languages need no hand-written unit text.
 *
 * Only the singular unit names appear as literals here: the plural forms are
 * produced by `Intl`.
 *
 * @module components/usage/pro-countdown-format
 */
import { formatCount } from '@/lib/ads/preview-format';
import type {
  CountdownBreakdown,
  CountdownUnit,
} from '@/lib/billing/pro-countdown/types';

export interface SegmentView {
  unit: CountdownUnit;
  value: number;
  digits: string;
  label: string;
  dim: boolean;
}

const ORDER: readonly CountdownUnit[] = [
  'month',
  'day',
  'hour',
  'minute',
  'second',
];

function valuesOf(b: CountdownBreakdown): Record<CountdownUnit, number> {
  return {
    month: b.months,
    day: b.days,
    hour: b.hours,
    minute: b.minutes,
    second: b.seconds,
  };
}

function unitFormatter(
  language: string,
  unit: CountdownUnit
): Intl.NumberFormat {
  const options: Intl.NumberFormatOptions = {
    style: 'unit',
    unit,
    unitDisplay: 'long',
    useGrouping: false,
  };
  try {
    return new Intl.NumberFormat(language, options);
  } catch {
    return new Intl.NumberFormat('en', options);
  }
}

function unitLabel(
  language: string,
  unit: CountdownUnit,
  value: number
): string {
  return unitFormatter(language, unit)
    .formatToParts(value)
    .filter((part) => part.type === 'unit')
    .map((part) => part.value)
    .join('')
    .trim();
}

// `Intl.ListFormat` ships in every supported browser and in Node, but the
// project's TypeScript `lib` stops at ES2020, so its shape is declared here.
interface ListFormatter {
  format(list: string[]): string;
}
type ListFormatConstructor = new (
  locales: string,
  options: { style: 'long'; type: 'conjunction' }
) => ListFormatter;

function listFormatter(language: string): ListFormatter {
  const ListFormat = (Intl as unknown as { ListFormat: ListFormatConstructor })
    .ListFormat;
  const options = { style: 'long', type: 'conjunction' } as const;
  try {
    return new ListFormat(language, options);
  } catch {
    return new ListFormat('en', options);
  }
}

/** Always five segments, month first. Leading zero segments are dimmed. */
export function formatSegments(
  language: string,
  b: CountdownBreakdown
): SegmentView[] {
  const values = valuesOf(b);
  let leading = true;
  return ORDER.map((unit) => {
    const value = values[unit];
    if (value !== 0) leading = false;
    return {
      unit,
      value,
      digits: formatCount(language, value),
      label: unitLabel(language, unit, value),
      dim: leading,
    };
  });
}

/** Spoken form for `aria-label`: leading zero units and the seconds are left out. */
export function formatDuration(
  language: string,
  b: CountdownBreakdown
): string {
  const values = valuesOf(b);
  const first = ORDER.findIndex((unit) => values[unit] !== 0);
  const parts = ORDER.filter(
    (unit, index) => first !== -1 && index >= first && unit !== 'second'
  ).map((unit) => unitFormatter(language, unit).format(values[unit]));
  if (parts.length === 0) {
    return unitFormatter(language, 'second').format(values.second);
  }
  return listFormatter(language).format(parts);
}

export function formatAddedAmount(
  language: string,
  amount: { unit: 'day' | 'hour'; value: number }
): string {
  return unitFormatter(language, amount.unit).format(amount.value);
}
