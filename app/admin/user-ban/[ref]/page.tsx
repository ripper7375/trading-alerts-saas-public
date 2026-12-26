import { notFound } from 'next/navigation';

import { BanCaseDetailView } from '@/components/admin/user-ban/case-detail';
import { CASE_REF_PATTERN } from '@/lib/admin/user-ban/types';
import { requireAdminPage } from '@/lib/auth/session';

interface AdminUserBanCasePageProps {
  params: Promise<{ ref: string }>;
}

/** User Ban: one case. */
export default async function AdminUserBanCasePage({
  params,
}: AdminUserBanCasePageProps): Promise<React.ReactElement> {
  await requireAdminPage();

  const { ref } = await params;
  if (!CASE_REF_PATTERN.test(ref)) notFound();

  return <BanCaseDetailView caseRef={ref} />;
}
