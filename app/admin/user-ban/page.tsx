import { BlockedEntries } from '@/components/admin/user-ban/blocked-entries';
import { BlockedSignups } from '@/components/admin/user-ban/blocked-signups';
import { BanCaseQueue } from '@/components/admin/user-ban/case-queue';
import { ManualBanButton } from '@/components/admin/user-ban/manual-ban';
import { BanSettingsPanel } from '@/components/admin/user-ban/settings-panel';
import { BanStatisticsPanel } from '@/components/admin/user-ban/statistics';
import { BanTabs } from '@/components/admin/user-ban/tabs';
import { Watchlist } from '@/components/admin/user-ban/watchlist';
import {
  banListQuerySchema,
  banSearchSchema,
  toBanListQuery,
  toBanSearchQuery,
} from '@/lib/admin/user-ban/query';
import { requireAdminPage } from '@/lib/auth/session';

interface AdminUserBanPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * User Ban: the case lists, the Watchlist, Statistics, the sign-up guard's lists and Settings
 * (design §11).
 * English only, like the other admin pages.
 */
export default async function AdminUserBanPage({
  searchParams,
}: AdminUserBanPageProps): Promise<React.ReactElement> {
  await requireAdminPage();

  const params = await searchParams;
  const tab = params['tab'];
  // An empty field of a search form is no filter.
  const given = Object.fromEntries(
    Object.entries(params).filter(([, value]) => value)
  );

  const body = (): React.ReactElement => {
    if (tab === 'settings') {
      return (
        <div className="space-y-4">
          <BanTabs current="settings" />
          <BanSettingsPanel />
        </div>
      );
    }
    if (tab === 'statistics') {
      const parsed = banSearchSchema.safeParse({ page: given['page'] });
      return (
        <BanStatisticsPanel page={parsed.success ? parsed.data.page : 1} />
      );
    }
    if (tab === 'signups' || tab === 'blocklist' || tab === 'watchlist') {
      const parsed = banSearchSchema.safeParse(given);
      const query = toBanSearchQuery(
        parsed.success ? parsed.data : banSearchSchema.parse({})
      );
      if (tab === 'watchlist') return <Watchlist query={query} />;
      return tab === 'signups' ? (
        <BlockedSignups query={query} />
      ) : (
        <BlockedEntries query={query} />
      );
    }
    const parsed = banListQuerySchema.safeParse(given);
    return (
      <BanCaseQueue
        query={toBanListQuery(
          parsed.success ? parsed.data : banListQuerySchema.parse({})
        )}
      />
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">User Ban</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Banned accounts and what happened to them. Open a case to act on it.
          </p>
        </div>
        <ManualBanButton />
      </div>
      {body()}
    </div>
  );
}
