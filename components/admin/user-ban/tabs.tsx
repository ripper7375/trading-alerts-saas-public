/**
 * The tabs of the User Ban console: the case lists, the Watchlist (UB-6a), Statistics (UB-7d1),
 * the sign-up guard's two lists (UB-5c) and Settings (design §11.2, UB3-8).
 */

import Link from 'next/link';

import { BAN_TABS, type BanTab } from '@/lib/admin/user-ban/types';

/** The tabs after the case lists. */
const OTHER_TABS = [
  'signups',
  'watchlist',
  'statistics',
  'blocklist',
  'settings',
] as const;
export type OtherBanTab = (typeof OTHER_TABS)[number];

const TAB_LABELS: Record<BanTab | OtherBanTab, string> = {
  review: 'Needs review',
  appeals: 'Appeals',
  active: 'Active bans',
  terminated: 'Terminated',
  signups: 'Blocked signups',
  watchlist: 'Watchlist',
  statistics: 'Statistics',
  blocklist: 'Block list',
  settings: 'Settings',
};

export function BanTabs({
  current,
}: {
  current: BanTab | OtherBanTab;
}): React.ReactElement {
  return (
    <nav aria-label="Case lists" className="flex flex-wrap gap-2">
      {[...BAN_TABS, ...OTHER_TABS].map((tab) => (
        <Link
          key={tab}
          href={`/admin/user-ban?tab=${tab}`}
          aria-current={tab === current ? 'page' : undefined}
          className={
            tab === current
              ? 'rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-foreground'
              : 'rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent'
          }
        >
          {TAB_LABELS[tab]}
        </Link>
      ))}
    </nav>
  );
}
