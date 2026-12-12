import { redirect } from 'next/navigation';

/**
 * `/admin` has no page of its own: the admin home lives at `/admin/dashboards`
 * and the Business Intelligence pages at `/admin/business-intelligence`.
 * Kept so `/admin` and every link or bookmark to it still land on the home.
 */
export default function AdminIndexPage(): never {
  redirect('/admin/dashboards');
}
