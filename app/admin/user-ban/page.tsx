import { BanCaseQueue } from '@/components/admin/user-ban/case-queue';
import { ManualBanButton } from '@/components/admin/user-ban/manual-ban';
import { BanSettingsPanel } from '@/components/admin/user-ban/settings-panel';
import { BanTabs } from '@/components/admin/user-ban/tabs';
import { banListQuerySchema, toBanListQuery } from '@/lib/admin/user-ban/query';
import { requireAdminPage } from '@/lib/auth/session';

interface AdminUserBanPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * User Ban: the case lists and Settings (design §11). English only, like the other admin pages.
 */
export default async function AdminUserBanPage({
  searchParams,
}: AdminUserBanPageProps): Promise<React.ReactElement> {
  await requireAdminPage();

  const params = await searchParams;
  const settings = params['tab'] === 'settings';
  const parsed = banListQuerySchema.safeParse(
    // An empty field of the search form is no filter.
    Object.fromEntries(Object.entries(params).filter(([, value]) => value))
  );
  const query = toBanListQuery(
    parsed.success ? parsed.data : banListQuerySchema.parse({})
  );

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
      {settings ? (
        <div className="space-y-4">
          <BanTabs current="settings" />
          <BanSettingsPanel />
        </div>
      ) : (
        <BanCaseQueue query={query} />
      )}
    </div>
  );
}
