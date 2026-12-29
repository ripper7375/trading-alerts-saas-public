'use client';

/** The case lists of the User Ban console: tabs, search, table and pages (design §11.2). */

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  BAN_ACCOUNT_TYPES,
  type BanCaseList,
  type BanListQuery,
} from '@/lib/admin/user-ban/types';
import { useLocale } from '@/lib/context/locale-context';

import { age } from './age';
import { BAN_CHANGED_EVENT } from './nav-badge';
import { BanTabs } from './tabs';

/** A case open this long is marked (design §10.4). It is never closed by itself. */
const LONG_OPEN_MS = 14 * 24 * 3_600_000;

const olderThan = (since: string, ms: number): boolean =>
  Date.now() - new Date(since).getTime() > ms;

/** How long the appeal has waited, and whether that is past the target or the case is old. */
function AppealWait({
  submittedAt,
  bannedAt,
  targetHours,
}: {
  submittedAt: string;
  bannedAt: string;
  targetHours: number;
}): React.ReactElement {
  return (
    <>
      <p>Waiting {age(submittedAt)}</p>
      {olderThan(submittedAt, targetHours * 3_600_000) && (
        <p className="text-amber-700 dark:text-amber-300">
          Past the {targetHours} h target
        </p>
      )}
      {olderThan(bannedAt, LONG_OPEN_MS) && (
        <p className="font-semibold text-red-600">Open more than 14 days</p>
      )}
    </>
  );
}

/** The same string for the page's address and the API call. */
function queryString(query: BanListQuery): string {
  const params = new URLSearchParams({
    tab: query.tab,
    page: String(query.page),
  });
  if (query.q) params.set('q', query.q);
  if (query.type) params.set('type', query.type);
  return params.toString();
}

export function BanCaseQueue({
  query,
}: {
  query: BanListQuery;
}): React.ReactElement {
  const { formatDateTime } = useLocale();
  const search = queryString(query);
  const [answer, setAnswer] = useState<{
    search: string;
    list: BanCaseList | null;
  } | null>(null);
  const [changes, setChanges] = useState(0);

  // A ban made from this page reloads the list.
  useEffect(() => {
    const changed = (): void => setChanges((count) => count + 1);
    window.addEventListener(BAN_CHANGED_EVENT, changed);
    return () => window.removeEventListener(BAN_CHANGED_EVENT, changed);
  }, []);

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      let list: BanCaseList | null = null;
      try {
        const response = await fetch(`/api/admin/user-ban/cases?${search}`, {
          cache: 'no-store',
        });
        if (response.ok) list = (await response.json()) as BanCaseList;
      } catch {
        // shown as "could not be loaded"
      }
      if (!stale) setAnswer({ search, list });
    };
    void load();
    return () => {
      stale = true;
    };
  }, [search, changes]);

  const loading = answer?.search !== search;
  const list = loading ? null : answer.list;

  return (
    <div className="space-y-4">
      <BanTabs current={query.tab} />

      <form
        key={search}
        method="get"
        action="/admin/user-ban"
        className="flex flex-wrap gap-2"
      >
        <input type="hidden" name="tab" value={query.tab} />
        <Input
          name="q"
          defaultValue={query.q ?? ''}
          maxLength={100}
          aria-label="Search by case, name or e-mail"
          placeholder="Case, name or e-mail"
          className="w-64"
        />
        <select
          name="type"
          defaultValue={query.type ?? ''}
          aria-label="Account type"
          className="rounded-md border border-border bg-background px-3 text-sm"
        >
          <option value="">All types</option>
          {BAN_ACCOUNT_TYPES.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      <Card className="border-border bg-card">
        <CardContent className="overflow-x-auto p-4">
          {loading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Loading…
            </p>
          ) : !list ? (
            <p role="alert" className="py-6 text-center text-sm text-red-600">
              The cases could not be loaded. Reload the page to try again.
            </p>
          ) : list.cases.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No cases here.
            </p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="pb-2 pr-4">Case</th>
                  <th className="pb-2 pr-4">User</th>
                  <th className="pb-2 pr-4">Type</th>
                  <th className="pb-2 pr-4">Banned</th>
                  <th className="pb-2 pr-4">Why</th>
                  <th className="pb-2 pr-4">Score</th>
                  {query.tab === 'appeals' && (
                    <th className="pb-2 pr-4">Appeal</th>
                  )}
                  <th className="pb-2">Age</th>
                </tr>
              </thead>
              <tbody>
                {list.cases.map((row) => (
                  <tr
                    key={row.ref}
                    className={`border-b border-border align-top ${row.seen ? '' : 'bg-amber-500/10'}`}
                  >
                    <td className="py-2 pr-4 font-mono">
                      <Link
                        href={`/admin/user-ban/${row.ref}`}
                        className="underline"
                      >
                        {row.ref}
                      </Link>
                      {!row.seen && <Badge className="ml-2">New</Badge>}
                    </td>
                    <td className="py-2 pr-4">{row.maskedEmail}</td>
                    <td className="py-2 pr-4">
                      <span className="flex flex-wrap gap-1">
                        {row.types.map((type) => (
                          <Badge key={type} variant="outline">
                            {type}
                          </Badge>
                        ))}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      {formatDateTime(row.bannedAt)}
                    </td>
                    <td className="max-w-md whitespace-pre-wrap break-words py-2 pr-4">
                      {row.summary}
                      {row.terminationRequested && (
                        <p className="text-amber-700 dark:text-amber-300">
                          Termination requested
                        </p>
                      )}
                      {row.undoUntil &&
                        new Date(row.undoUntil).getTime() > Date.now() && (
                          <p className="text-muted-foreground">
                            Undo possible until {formatDateTime(row.undoUntil)}
                          </p>
                        )}
                    </td>
                    <td className="py-2 pr-4">{row.score}</td>
                    {query.tab === 'appeals' && (
                      <td className="whitespace-nowrap py-2 pr-4">
                        {row.appealSubmittedAt && (
                          <AppealWait
                            submittedAt={row.appealSubmittedAt}
                            bannedAt={row.bannedAt}
                            targetHours={list.appealTargetHours ?? 72}
                          />
                        )}
                      </td>
                    )}
                    <td className="whitespace-nowrap py-2">
                      {age(row.bannedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {list && list.totalPages > 1 && (
        <div className="flex items-center gap-4 text-sm">
          {list.page > 1 && (
            <Link
              href={`/admin/user-ban?${queryString({ ...query, page: list.page - 1 })}`}
              className="underline"
            >
              Previous
            </Link>
          )}
          <span className="text-muted-foreground">
            Page {list.page} of {list.totalPages} ({list.total} cases)
          </span>
          {list.page < list.totalPages && (
            <Link
              href={`/admin/user-ban?${queryString({ ...query, page: list.page + 1 })}`}
              className="underline"
            >
              Next
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
