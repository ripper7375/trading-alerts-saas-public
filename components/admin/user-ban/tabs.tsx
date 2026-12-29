/** The tabs of the User Ban console: the case lists and Settings (design §11.2, UB3-8). */

import Link from 'next/link';

import { BAN_TABS, type BanTab } from '@/lib/admin/user-ban/types';

const TAB_LABELS: Record<BanTab | 'settings', string> = {
  review: 'Needs review',
  appeals: 'Appeals',
  active: 'Active bans',
  terminated: 'Terminated',
  settings: 'Settings',
};

export function BanTabs({
  current,
}: {
  current: BanTab | 'settings';
}): React.ReactElement {
  return (
    <nav aria-label="Case lists" className="flex flex-wrap gap-2">
      {([...BAN_TABS, 'settings'] as const).map((tab) => (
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
