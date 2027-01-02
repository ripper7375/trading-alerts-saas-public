'use client';

/**
 * The "Watchlist" tab (design §11.2, orders UB-6a, UB-6b and UB-6c1): accounts whose stored signals
 * reached "watch" or "would ban", that sent hostile input or that kept trying. Nothing was done to
 * these accounts: a row can only be answered "Real" or "False positive" (order UB-7d1). What an
 * account sent is shown as plain text.
 */

import { Card, CardContent } from '@/components/ui/card';
import type { BanSearchQuery, BanWatchList } from '@/lib/admin/user-ban/types';
import { useLocale } from '@/lib/context/locale-context';

import { GuardNotice, GuardPager, useGuardList } from './guard-list';
import { ReviewButtons } from './signal-review';
import { BanTabs } from './tabs';

const API = '/api/admin/user-ban/watchlist';

const VERDICTS = {
  would_ban: 'Would ban',
  watch: 'Watch',
  flagged: 'Flagged',
} as const;

/** The rules of an account, with the number of tries where one was counted. */
const rulesOf = (row: BanWatchList['accounts'][number]): string =>
  row.rules
    .map((rule) => {
      const tries = row.attempts?.[rule];
      return tries ? `${rule} (${tries}+ tries)` : rule;
    })
    .join(', ');

export function Watchlist({
  query,
}: {
  query: BanSearchQuery;
}): React.ReactElement {
  const { formatDateTime } = useLocale();
  const { loading, list, notice, settled } = useGuardList<BanWatchList>(
    API,
    query
  );

  return (
    <div className="space-y-4">
      <BanTabs current="watchlist" />
      <p className="text-sm text-muted-foreground">
        Nothing is enforced: “Would ban” marks an account that enforcement would
        have acted on; “Flagged” marks input or repeated tries that were
        recorded, below the watch score. No account on this list has been
        changed.
      </p>
      <GuardNotice notice={notice} />

      <Card className="border-border bg-card">
        <CardContent className="overflow-x-auto p-4">
          {loading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Loading…
            </p>
          ) : !list ? (
            <p role="alert" className="py-6 text-center text-sm text-red-600">
              The watchlist could not be loaded. Reload the page to try again.
            </p>
          ) : list.accounts.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Nothing on the watchlist.
            </p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="pb-2 pr-4">Account</th>
                  <th className="pb-2 pr-4">Verdict</th>
                  <th className="pb-2 pr-4">Score</th>
                  <th className="pb-2 pr-4">Signals</th>
                  <th className="pb-2 pr-4">Rules</th>
                  <th className="pb-2 pr-4">Routes</th>
                  <th className="pb-2 pr-4">Flagged input</th>
                  <th className="pb-2 pr-4">First seen</th>
                  <th className="pb-2 pr-4">Last seen</th>
                  <th className="pb-2">Review</th>
                </tr>
              </thead>
              <tbody>
                {list.accounts.map((row) => (
                  <tr
                    key={row.userId}
                    className="border-b border-border align-top"
                  >
                    <td className="py-2 pr-4">
                      <p>{row.maskedEmail}</p>
                      <p className="break-all font-mono text-xs">
                        {row.userId}
                      </p>
                    </td>
                    <td className="py-2 pr-4">{VERDICTS[row.verdict]}</td>
                    <td className="py-2 pr-4">{row.score}</td>
                    <td className="py-2 pr-4">{row.signals}</td>
                    <td className="py-2 pr-4 font-mono">{rulesOf(row)}</td>
                    <td className="py-2 pr-4">
                      <ul className="font-mono text-xs">
                        {row.routes.map((route) => (
                          <li key={route} className="break-all">
                            {route}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="py-2 pr-4">
                      {row.matches.length === 0 ? (
                        '—'
                      ) : (
                        <ul className="w-72 space-y-2 text-xs">
                          {row.matches.map((match, i) => (
                            <li key={`${match.ruleId}|${match.at}|${i}`}>
                              <p className="break-words font-mono text-muted-foreground">
                                {match.ruleId} · {match.field} ·{' '}
                                {match.matchClass}
                              </p>
                              <code className="block whitespace-pre-wrap font-mono [overflow-wrap:anywhere]">
                                {match.extract}
                              </code>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      {formatDateTime(row.firstAt)}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      {formatDateTime(row.lastAt)}
                    </td>
                    <td className="py-2">
                      <ReviewButtons row={row} onSettled={settled} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <GuardPager tab="watchlist" query={query} list={list} noun="accounts" />
    </div>
  );
}
