/**
 * The "Statistics" tab (order UB-7d1): what each rule recorded each month, how the reviews judged
 * it, and the review log. Rendered on the server. Notes are shown as plain text.
 */

import Link from 'next/link';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getBanStatistics } from '@/lib/admin/user-ban/statistics';
import type { BanStatistics } from '@/lib/admin/user-ban/types';
import { formatDateTimeInZone } from '@/lib/i18n/format-datetime';
import { getServerLocalePreferences } from '@/lib/i18n/server-locale';

import { BanTabs } from './tabs';

const VERDICTS = { real: 'Real', false_positive: 'False positive' } as const;

const RULE_COLUMNS = [
  'Month (UTC)',
  'Rule',
  'Signals',
  'Accounts',
  'Watch',
  'Would ban',
  'Marked real',
  'False positive',
];

const LOG_COLUMNS = ['Date', 'Admin', 'Account', 'Rules', 'Verdict', 'Note'];

function Table({
  columns,
  children,
}: {
  columns: string[];
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-border text-muted-foreground">
          {columns.map((column) => (
            <th key={column} className="pb-2 pr-4">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Empty({ text }: { text: string }): React.ReactElement {
  return (
    <p className="py-6 text-center text-sm text-muted-foreground">{text}</p>
  );
}

const pageHref = (page: number): string =>
  `/admin/user-ban?tab=statistics&page=${page}`;

async function load(page: number): Promise<BanStatistics | null> {
  try {
    return await getBanStatistics(page);
  } catch (error) {
    console.error('[user-ban] statistics failed:', error);
    return null;
  }
}

export async function BanStatisticsPanel({
  page,
}: {
  page: number;
}): Promise<React.ReactElement> {
  const [data, prefs] = await Promise.all([
    load(page),
    getServerLocalePreferences(),
  ]);

  return (
    <div className="space-y-4">
      <BanTabs current="statistics" />
      {!data ? (
        <p role="alert" className="text-sm text-red-600">
          The statistics could not be loaded. Reload the page to try again.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Counted now, from the records still kept: signals are deleted after
            their retention time, reviews are not. A review counts under the
            month of the newest signal it covered. Only signals charged to an
            account are counted.
          </p>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Rules by month</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {data.rules.length === 0 ? (
                <Empty text="No signals are kept." />
              ) : (
                <Table columns={RULE_COLUMNS}>
                  {data.rules.map((row) => (
                    <tr
                      key={`${row.month}|${row.ruleId}`}
                      className="border-b border-border"
                    >
                      <td className="whitespace-nowrap py-2 pr-4">
                        {row.month}
                      </td>
                      <td className="py-2 pr-4 font-mono">{row.ruleId}</td>
                      <td className="py-2 pr-4">{row.signals}</td>
                      <td className="py-2 pr-4">{row.accounts}</td>
                      <td className="py-2 pr-4">{row.watch}</td>
                      <td className="py-2 pr-4">{row.wouldBan}</td>
                      <td className="py-2 pr-4">{row.real}</td>
                      <td className="py-2 pr-4">{row.falsePositive}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Review log</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 overflow-x-auto">
              {data.reviews.length === 0 ? (
                <Empty text="No reviews yet." />
              ) : (
                <Table columns={LOG_COLUMNS}>
                  {data.reviews.map((row) => (
                    <tr
                      key={row.id}
                      className="border-b border-border align-top"
                    >
                      <td className="whitespace-nowrap py-2 pr-4">
                        {formatDateTimeInZone(row.at, prefs)}
                      </td>
                      <td className="break-all py-2 pr-4">{row.admin}</td>
                      <td className="py-2 pr-4">
                        <p>{row.maskedEmail}</p>
                        <p className="break-all font-mono text-xs">
                          {row.userId}
                        </p>
                      </td>
                      <td className="py-2 pr-4 font-mono">
                        {row.rules.join(', ')}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-4">
                        {VERDICTS[row.verdict]}
                      </td>
                      <td className="max-w-md whitespace-pre-wrap py-2 [overflow-wrap:anywhere]">
                        {row.note}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
              {data.totalPages > 1 && (
                <div className="flex items-center gap-4 text-sm">
                  {data.page > 1 && (
                    <Link href={pageHref(data.page - 1)} className="underline">
                      Previous
                    </Link>
                  )}
                  <span className="text-muted-foreground">
                    Page {data.page} of {data.totalPages} ({data.total} reviews)
                  </span>
                  {data.page < data.totalPages && (
                    <Link href={pageHref(data.page + 1)} className="underline">
                      Next
                    </Link>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
