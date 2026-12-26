import { BanCaseQueue } from '@/components/admin/user-ban/case-queue';
import { banListQuerySchema, toBanListQuery } from '@/lib/admin/user-ban/query';
import { requireAdminPage } from '@/lib/auth/session';

interface AdminUserBanPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** User Ban: the case lists (design §11). English only, like the other admin pages. */
export default async function AdminUserBanPage({
  searchParams,
}: AdminUserBanPageProps): Promise<React.ReactElement> {
  await requireAdminPage();

  const parsed = banListQuerySchema.safeParse(
    // An empty field of the search form is no filter.
    Object.fromEntries(
      Object.entries(await searchParams).filter(([, value]) => value)
    )
  );
  const query = toBanListQuery(
    parsed.success ? parsed.data : banListQuerySchema.parse({})
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">User Ban</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Banned accounts and what happened to them. This console only reads;
          the actions come later.
        </p>
      </div>
      <BanCaseQueue query={query} />
    </div>
  );
}
