import { redirect } from 'next/navigation';

import { getSession } from '@/lib/auth/session';

/**
 * `/dashboard` no longer has a page of its own: the overview became the Usage
 * Meter at `/usage` (PRO only). Links and bookmarks that still point here (the
 * affiliate portal's "Back to App", the welcome page's "User Dashboard", the 404
 * page) mean "take me to my workspace", so they land on the workspace of the
 * signed-in trader's plan instead of on a meter a FREE trader cannot use.
 */
export default async function DashboardRedirectPage(): Promise<never> {
  const session = await getSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  redirect(session.user.tier === 'PRO' ? '/terminal' : '/free');
}
