import Link from 'next/link';
import { redirect } from 'next/navigation';

import { UserBanNavBadge } from '@/components/admin/user-ban/nav-badge';
import { LoginTracker } from '@/components/auth/login-tracker';
import { TokenRefreshProvider } from '@/components/auth/token-refresh-provider';
import { Badge } from '@/components/ui/badge';
import { getSession, requireAdminPage } from '@/lib/auth/session';
import { getServerAppearance } from '@/lib/appearance/server-appearance';
import { cn } from '@/lib/utils';
import { getServerLanguage } from '@/lib/i18n/server-locale';
import { getDictionary } from '@/lib/i18n/get-dictionary';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface AdminLayoutProps {
  children: React.ReactNode;
}

interface AdminNavItem {
  id: string;
  icon: string;
  labelKey: string;
  fallback: string;
  href: string;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// NAVIGATION CONFIGURATION
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const adminNavItems: AdminNavItem[] = [
  {
    id: 'dashboard',
    icon: '📊',
    labelKey: 'nav.admin.dashboard',
    fallback: 'Dashboard',
    href: '/admin/dashboards',
  },
  {
    id: 'bi-dashboards',
    icon: '📈',
    labelKey: 'nav.admin.bi_dashboards',
    fallback: 'Business Intelligence',
    href: '/admin/business-intelligence',
  },
  {
    id: 'users',
    icon: '👥',
    labelKey: 'nav.admin.users',
    fallback: 'Users',
    href: '/admin/users',
  },
  {
    id: 'transfers',
    icon: '🏦',
    labelKey: 'nav.admin.transfers',
    fallback: 'Bank Transfers',
    href: '/admin/payments/transfers',
  },
  {
    id: 'remittance',
    icon: '💱',
    labelKey: 'nav.admin.remittance',
    fallback: 'Remittance',
    href: '/admin/remittance',
  },
  {
    id: 'fraud-alerts',
    icon: '🚩',
    labelKey: 'nav.admin.fraud_alerts',
    fallback: 'Fraud Alerts',
    href: '/admin/fraud-alerts',
  },
  {
    id: 'user-ban',
    icon: '🛡️',
    labelKey: 'nav.admin.user_ban',
    fallback: 'User Ban',
    href: '/admin/user-ban',
  },
  {
    id: 'api-usage',
    icon: '🔌',
    labelKey: 'nav.admin.api_usage',
    fallback: 'API Usage',
    href: '/admin/api-usage',
  },
  {
    id: 'status',
    icon: '🟢',
    labelKey: 'nav.admin.system_status',
    fallback: 'System Status',
    href: '/status',
  },
  {
    id: 'errors',
    icon: '🚨',
    labelKey: 'nav.admin.system_errors',
    fallback: 'System Errors',
    href: '/admin/errors',
  },
  {
    id: 'affiliates',
    icon: '🤝',
    labelKey: 'nav.admin.affiliates',
    fallback: 'Affiliates & Reports',
    href: '/admin/affiliates',
  },
  {
    id: 'affiliate-view-as',
    icon: '👁️',
    labelKey: 'nav.admin.affiliate_view_as',
    fallback: 'View as Affiliate',
    href: '/admin/affiliates/view-as',
  },
  {
    id: 'disbursement',
    icon: '💸',
    labelKey: 'nav.admin.disbursements',
    fallback: 'Disbursements',
    href: '/admin/disbursement',
  },
  {
    id: 'affiliate-settings',
    icon: '⚙️',
    labelKey: 'nav.admin.affiliate_settings',
    fallback: 'Affiliate Settings',
    href: '/admin/settings/affiliate',
  },
  {
    id: 'resellers',
    icon: '🤝',
    labelKey: 'nav.admin.resellers',
    fallback: 'Resellers',
    href: '/admin/resellers',
  },
  {
    id: 'reseller-settings',
    icon: '🏷️',
    labelKey: 'nav.admin.reseller_settings',
    fallback: 'Reseller Settings',
    href: '/admin/settings/reseller',
  },
  {
    id: 'sample-codes',
    icon: '🎟️',
    labelKey: 'nav.admin.sample_codes',
    fallback: 'Free samples',
    href: '/admin/sample-codes',
  },
  {
    id: 'private-offers',
    icon: '🎁',
    labelKey: 'nav.admin.private_offers',
    fallback: 'Private Offers',
    href: '/admin/private-offers',
  },
  {
    id: 'system-terminals',
    icon: '🖥️',
    labelKey: 'nav.admin.system_terminals',
    fallback: 'Terminals & Flask API',
    href: '/admin/system/terminals',
  },
  {
    id: 'system-jobs',
    icon: '⏱️',
    labelKey: 'nav.admin.system_jobs',
    fallback: 'Scheduled Jobs',
    href: '/admin/system/jobs',
  },
  {
    id: 'system-outbox',
    icon: '📤',
    labelKey: 'nav.admin.system_outbox',
    fallback: 'Outbox Queue',
    href: '/admin/system/outbox',
  },
  {
    id: 'system-config-history',
    icon: '📜',
    labelKey: 'nav.admin.system_config_history',
    fallback: 'Config History',
    href: '/admin/system/config-history',
  },
  {
    id: 'notifications-broadcast',
    icon: '📢',
    labelKey: 'nav.admin.notifications_broadcast',
    fallback: 'Broadcast',
    href: '/admin/notifications/broadcast',
  },
  {
    id: 'resources',
    icon: '🎨',
    labelKey: 'nav.admin.resources',
    fallback: 'Marketing Resources',
    href: '/admin/resources',
  },
  {
    id: 'tutorials',
    icon: '🎓',
    labelKey: 'nav.admin.tutorials',
    fallback: 'Academy Tutorials',
    href: '/admin/tutorials',
  },
];

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ADMIN LAYOUT COMPONENT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Admin Layout - Server Component
 *
 * `/admin` -- deliberately NOT under `app/(dashboard)/` (moved there Session
 * 9-10). `app/(dashboard)/layout.tsx` (legacy Header/Sidebar/Footer, still
 * "Trading Alerts"-branded) used to wrap this layout, giving every admin
 * route double chrome -- flagged by Session 9-4's own migration-stack-
 * analysis.md entry and confirmed live at 9-10's CONFIRM (2 <header>s, 2
 * <aside>s, 1 legacy <footer>, real non-zero layout). Promoted to a
 * top-level route mirroring 9-5's `/settings` precedent (see
 * app/settings/layout.tsx's own doc comment) and app/dashboard/layout.tsx's
 * `/dashboard` precedent; `app/(dashboard)/` retired entirely.
 *
 * Features:
 * - Admin role verification (403 if not admin)
 * - Dark theme sidebar with navigation
 * - Top bar with admin badge and user info
 * - "Back to App" link
 *
 * Security:
 * - Checks session exists (redirects to login if not)
 * - Checks user role is ADMIN (redirects to dashboard with error if not)
 */
export default async function AdminLayout({
  children,
}: AdminLayoutProps): Promise<React.ReactElement> {
  // Get session
  const session = await getSession();

  // Check authentication
  if (!session?.user?.id) {
    redirect('/login?callbackUrl=/admin');
  }

  // Admin role, two-factor authentication and (WS-12b) a session that could be checked. It has
  // the database fallback for a stale JWT role claim (a freshly promoted admin).
  await requireAdminPage();

  const userName = session.user.name || session.user.email || 'Admin';
  const appearance = await getServerAppearance();
  const dict = getDictionary(await getServerLanguage());

  return (
    <div
      className="min-h-screen bg-background text-foreground"
      data-accent={appearance.accent}
      style={
        {
          '--chart-candle-up': appearance.chartUpColor,
          '--chart-candle-down': appearance.chartDownColor,
          '--chart-grid-opacity': (appearance.gridOpacity / 100).toString(),
        } as React.CSSProperties
      }
    >
      <LoginTracker />
      <TokenRefreshProvider />

      {/* Top Bar */}
      <header className="border-b border-border bg-card px-4 py-4 sm:px-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 sm:gap-4">
            <h1 className="text-lg font-bold sm:text-xl">
              {dict['nav.admin.panel_title'] ?? 'Admin Panel'}
            </h1>
            <Badge className="bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-700 hover:bg-amber-500/15 dark:text-amber-300">
              {dict['nav.admin.badge'] ?? 'ADMIN'}
            </Badge>
          </div>
          <div className="flex items-center gap-3 sm:gap-4">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {userName}
            </span>
            <Link
              href="/dashboard"
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              ← {dict['nav.admin.back_to_app'] ?? 'Back to App'}
            </Link>
          </div>
        </div>
      </header>

      <div className="flex">
        {/* Sidebar */}
        <aside
          aria-label="Admin navigation"
          className="min-h-[calc(100vh-65px)] w-16 shrink-0 border-r border-border bg-card p-2 sm:w-64 sm:p-4"
        >
          <nav aria-label="Admin sections" className="space-y-1 sm:space-y-2">
            {adminNavItems.map((item) => {
              const link = (
                <Link
                  key={item.id}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-3 rounded-lg px-2 py-3 sm:px-4',
                    'text-muted-foreground hover:bg-accent hover:text-foreground',
                    'transition-colors'
                  )}
                >
                  <span className="text-lg sm:text-xl">{item.icon}</span>
                  <span className="hidden sm:inline">
                    {dict[item.labelKey] ?? item.fallback}
                  </span>
                </Link>
              );
              if (item.id !== 'user-ban') return link;
              // The badge and its toast sit beside the link: a button must not be inside one.
              return (
                <div key={item.id} className="relative">
                  {link}
                  <UserBanNavBadge />
                </div>
              );
            })}
          </nav>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* System Status -- links to a real check, does not claim one */}
          <Link
            href="/admin/system/terminals"
            className="hidden rounded-lg bg-accent/50 px-4 py-3 transition-colors hover:bg-accent sm:block"
          >
            <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">
              {dict['nav.admin.system_status'] ?? 'System Status'}
            </p>
            <span className="text-sm text-amber-600 dark:text-amber-400">
              {dict['nav.admin.check_terminals_jobs'] ??
                'Check terminals & jobs'}{' '}
              →
            </span>
          </Link>
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-auto p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
