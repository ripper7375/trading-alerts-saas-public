'use client';

/**
 * "Top-up history" under the PRO countdown (Phase 2, design doc §6): one row
 * per Reseller code the user redeemed, with when, how many days and the last
 * four characters of the code.
 *
 * No display text lives here: every sentence arrives in `labels`, resolved by
 * the server page from the dictionary; the unit word comes from `Intl`. The
 * rows hold nothing but the three allowed fields (`TopUpRow`).
 *
 * @module components/usage/top-up-history
 */
import { History } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fillTemplate } from '@/lib/ads/preview-format';
import type { TopUpRow } from '@/lib/billing/pro-countdown/types';
import { useLocale } from '@/lib/context/locale-context';

import { formatAddedAmount } from './pro-countdown-format';

export interface TopUpHistoryLabels {
  title: string;
  /** Contains `{amount}`. */
  amount: string;
  /** Contains `{last4}`. */
  code: string;
  empty: string;
  note: string;
}

const LAST4 = '{last4}';

/** The code line, with only the characters of the code forced left to right. */
function CodeLine({
  template,
  last4,
}: {
  template: string;
  last4: string;
}): React.JSX.Element {
  const at = template.indexOf(LAST4);
  if (at === -1) return <>{template}</>;
  return (
    <>
      {template.slice(0, at)}
      <bdi dir="ltr">{last4}</bdi>
      {template.slice(at + LAST4.length)}
    </>
  );
}

export function TopUpHistory({
  rows,
  labels,
}: {
  rows: readonly TopUpRow[];
  labels: TopUpHistoryLabels;
}): React.JSX.Element {
  const { language, formatDateTime } = useLocale();

  return (
    <Card className="bg-white dark:bg-gray-800" data-testid="top-up-history">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-gray-600 dark:text-gray-400">
          {labels.title}
        </CardTitle>
        <History className="h-5 w-5 text-gray-400" aria-hidden="true" />
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {rows.length === 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {labels.empty}
          </p>
        ) : (
          <>
            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
              {rows.map((row, index) => (
                <li
                  key={`${row.redeemedAt}-${row.codeLast4}-${index}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm"
                >
                  <span className="text-gray-700 dark:text-gray-200">
                    {formatDateTime(row.redeemedAt)}
                  </span>
                  <span className="font-medium text-green-700 dark:text-green-400">
                    {fillTemplate(labels.amount, {
                      amount: formatAddedAmount(language, {
                        unit: 'day',
                        value: row.dayCount,
                      }),
                    })}
                  </span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    <CodeLine template={labels.code} last4={row.codeLast4} />
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {labels.note}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
