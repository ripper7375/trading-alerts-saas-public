'use client';

/**
 * What the sign-up guard's two lists share (order UB-5c): loading a page, searching it, paging and
 * saying what an action did.
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { BanSearchQuery } from '@/lib/admin/user-ban/types';

import { NOTICE_TONES, type ActionNotice } from './action-client';

/** The same string for the page's address and the API call. */
function queryString(query: BanSearchQuery): string {
  const params = new URLSearchParams({ page: String(query.page) });
  if (query.q) params.set('q', query.q);
  return params.toString();
}

export interface GuardList<T> {
  loading: boolean;
  /** Null while loading, and when it could not be loaded. */
  list: T | null;
  notice: ActionNotice | null;
  /** Says what an action did and loads the list again. */
  settled: (notice: ActionNotice) => void;
}

export function useGuardList<T>(
  api: string,
  query: BanSearchQuery
): GuardList<T> {
  const url = `${api}?${queryString(query)}`;
  const [answer, setAnswer] = useState<{ url: string; list: T | null } | null>(
    null
  );
  const [changes, setChanges] = useState(0);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      let list: T | null = null;
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (response.ok) list = (await response.json()) as T;
      } catch {
        // shown as "could not be loaded"
      }
      if (!stale) setAnswer({ url, list });
    };
    void load();
    return () => {
      stale = true;
    };
  }, [url, changes]);

  const loading = answer?.url !== url;
  return {
    loading,
    list: loading ? null : answer.list,
    notice,
    settled: (next) => {
      setNotice(next);
      setChanges((count) => count + 1);
    },
  };
}

export function GuardSearch({
  tab,
  query,
  label,
  placeholder,
}: {
  tab: string;
  query: BanSearchQuery;
  label: string;
  placeholder: string;
}): React.ReactElement {
  return (
    <form
      key={query.q ?? ''}
      method="get"
      action="/admin/user-ban"
      className="flex flex-wrap gap-2"
    >
      <input type="hidden" name="tab" value={tab} />
      <Input
        name="q"
        defaultValue={query.q ?? ''}
        maxLength={100}
        aria-label={label}
        placeholder={placeholder}
        className="w-64"
      />
      <Button type="submit" variant="outline">
        Search
      </Button>
    </form>
  );
}

export function GuardNotice({
  notice,
}: {
  notice: ActionNotice | null;
}): React.ReactElement | null {
  if (!notice) return null;
  return (
    <p
      role={notice.tone === 'error' ? 'alert' : 'status'}
      data-testid="action-notice"
      className={`rounded-lg border p-3 text-sm ${NOTICE_TONES[notice.tone]}`}
    >
      {notice.text}
    </p>
  );
}

export function GuardPager({
  tab,
  query,
  list,
  noun,
}: {
  tab: string;
  query: BanSearchQuery;
  list: { page: number; totalPages: number; total: number } | null;
  noun: string;
}): React.ReactElement | null {
  if (!list || list.totalPages <= 1) return null;
  const href = (page: number): string =>
    `/admin/user-ban?tab=${tab}&${queryString({ ...query, page })}`;
  return (
    <div className="flex items-center gap-4 text-sm">
      {list.page > 1 && (
        <Link href={href(list.page - 1)} className="underline">
          Previous
        </Link>
      )}
      <span className="text-muted-foreground">
        Page {list.page} of {list.totalPages} ({list.total} {noun})
      </span>
      {list.page < list.totalPages && (
        <Link href={href(list.page + 1)} className="underline">
          Next
        </Link>
      )}
    </div>
  );
}
