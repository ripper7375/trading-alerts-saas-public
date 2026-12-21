'use client';

import { Fragment, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { getSession, signOut, useSession } from 'next-auth/react';
import {
  Gauge,
  Bell,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Download,
  ShieldCheck,
  Sparkles,
  Lock,
  Home,
  CreditCard,
  Settings,
  Share2,
  Store,
  LogOut,
  Inbox,
  HelpCircle,
  LogIn,
  UserRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import type { Tier } from '@/lib/tier-config';
import { isAuthBridgeEnabled } from '@/lib/auth/auth-bridge-flag';
import {
  DEFAULT_ZOOM_PROFILE_ID,
  type ZoomProfileId,
} from '@/lib/charts/zoom-profiles';
import { useLocale } from '@/lib/context/locale-context';
import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';
import { chatSocketManager } from '@/lib/socket-client';
import { previewLoginHref } from '@/lib/ads/preview-links';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';

import { ExploreSheet, type ExploreTopic } from './ads/explore-sheet';
import { useDemo } from './chat/demo-source';
import { ThreadList } from './chat/thread-list';
import { ProFeatureLinks } from './sidebar/pro-feature-links';
import { ZoomMenu } from './sidebar/zoom-menu';

interface ChatSidebarProps {
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  tier?: Tier;
  onTierChange?: (tier: Tier) => void;
  onNavigate?: (page: any) => void;
  onOpenUpgradeModal?: (featureName: string) => void;
  activePage?: string;
  unreadAlertsCount?: number;
  /** The timeframe profile on screen; read with `onSelectZoomProfile`. */
  zoomProfileId?: ZoomProfileId;
  /** The Zoom menu is shown only when this is given. */
  onSelectZoomProfile?: (id: ZoomProfileId) => void;
  /**
   * `/terminal-ads` (plan TA-P5, §5.5): the sidebar of a signed-out visitor. It links to no protected
   * page or route and prefetches nothing. Real-Time Alerts and Notifications open a
   * preview sheet, Usage is left out, PRO Upgrade is offered, Management, Sessions, the PRO pages, PNG Download and the
   * account menu are left out, and the footer is a Guest badge with Sign in. Off when omitted.
   */
  presentationMode?: boolean;
  /**
   * With `presentationMode`: the host shows the preview sheet itself (the phone's Menu sheet, which
   * unmounts this sidebar when it closes). Omitted, the sidebar renders the sheet.
   */
  onOpenExplore?: (topic: ExploreTopic) => void;
}

/**
 * Batch-0 finding (codebase-2-parity-audit/batch-0-shared-shell.md): the
 * seed-code version of this file hardcodes slate-N and dark:bg-[hex] classes
 * regardless of theme, so Light Clean Mode never actually re-themes it.
 * Rewritten here to use the sidebar-N semantic tokens (app/globals.css,
 * Session 9-1) instead -- same structure and icons, theme-reactive colors.
 */
export function ChatSidebar({
  isCollapsed = false,
  onToggleCollapse,
  tier = 'PRO',
  unreadAlertsCount = 0,
  zoomProfileId = DEFAULT_ZOOM_PROFILE_ID,
  onSelectZoomProfile,
  presentationMode = false,
  onOpenExplore,
}: ChatSidebarProps) {
  const pathname = usePathname();
  const { t, language } = useLocale();
  const { data: session } = useSession();
  // The portal link is for enrolled affiliates, and for everyone only while the
  // program is advertised (the program stays usable by link)
  const { programVisible } = useAffiliateConfig();
  const showAffiliatePortal =
    programVisible || session?.user?.isAffiliate === true;
  const currentTier: Tier =
    pathname === '/free'
      ? 'FREE'
      : ((session?.user?.tier as Tier | undefined) ?? tier);
  // a signed-out visitor's sidebar prefetches nothing: protected targets would answer 401/403
  const prefetch = presentationMode ? false : undefined;
  const userName = session?.user?.name || 'Trader';
  const userInitials = userName
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
  // the Free tier's one thread is the recorded example (ADR-072, ADR-098 D19)
  const demo = useDemo(language);

  const [exploreTopic, setExploreTopic] = useState<ExploreTopic | null>(null);
  const openExplore = onOpenExplore ?? setExploreTopic;
  // the guest footer of `presentationMode` only (TA-T4)
  const countSignInIntent = (): void =>
    trackPreviewEvent('SignupIntent', { customData: { source: 'sidebar' } });

  // Same bridge-aware logout as components/layout/header.tsx.
  const handleLogout = async (): Promise<void> => {
    chatSocketManager.disconnect();
    if (isAuthBridgeEnabled()) {
      await fetch('/api/auth/token-logout', { method: 'POST' });
      await signOut({ redirect: false });
      await getSession();
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full browser navigation is deliberate here, see components/layout/header.tsx's own handleLogout comment
      window.location.href = '/login';
      return;
    }
    await signOut({ redirect: false });
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- same as above
    window.location.href = '/login';
  };

  // `explore`: in a presentation the item opens that preview sheet instead of its page
  const navItems: Array<{
    label: string;
    href: string;
    icon: typeof Home;
    badge?: string | number;
    isProGated?: boolean;
    explore?: ExploreTopic;
  }> = [
    {
      label: t('nav.home', 'Home Page'),
      href: '/',
      icon: Home,
    },
    {
      label: t('nav.alerts', 'Real-Time Alerts'),
      href: '/alerts',
      icon: Bell,
      badge:
        currentTier === 'FREE'
          ? 'PRO'
          : unreadAlertsCount > 0
            ? unreadAlertsCount
            : undefined,
      isProGated: currentTier === 'FREE',
      explore: 'alerts',
    },
    {
      label: t('nav.notifications', 'Notifications'),
      href: '/notifications',
      icon: Inbox,
      explore: 'notifications',
    },
    // The Usage Meter is a PRO page; a signed-out visitor has nothing to meter,
    // so a presentation leaves it out
    ...(presentationMode
      ? []
      : [
          {
            label: t('nav.usage', 'Usage'),
            href: '/usage',
            icon: Gauge,
            badge: currentTier === 'FREE' ? 'PRO' : undefined,
            isProGated: currentTier === 'FREE',
          },
        ]),
    // a presentation draws the PRO workspace, but its visitor has no plan yet
    ...(currentTier === 'FREE' || presentationMode
      ? [
          {
            label: t('nav.pro_upgrade', 'PRO Upgrade'),
            href: '/pricing',
            icon: CreditCard,
          },
        ]
      : []),
  ];

  const managementNavItems = [
    {
      label: t('nav.profile', 'Account Settings'),
      href: '/settings/profile',
      icon: Settings,
    },
    {
      label: t('nav.help', 'Help & Support'),
      href: '/settings/help',
      icon: HelpCircle,
    },
    ...(showAffiliatePortal
      ? [
          {
            label: t('nav.affiliate', 'Affiliate Portal'),
            href: '/affiliate/dashboard',
            icon: Share2,
          },
        ]
      : []),
    {
      label: t('nav.reseller', 'Reseller'),
      href: '/reseller',
      icon: Store,
    },
  ];

  return (
    <aside className="relative z-20 flex h-full w-full select-none flex-col overflow-hidden border-r border-sidebar-border bg-sidebar shadow-2xl">
      {/* Brand & Tier Badge */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border bg-sidebar px-3.5">
        {!isCollapsed && (
          <div className="flex min-w-0 flex-col justify-center">
            <div className="flex items-center gap-2 truncate text-base font-bold tracking-tight">
              <Link
                prefetch={prefetch}
                href="/"
                className="flex items-center gap-2"
              >
                <div className="shadow-xs relative h-6 w-6 shrink-0 overflow-hidden rounded-md ring-1 ring-amber-500/40">
                  <Image
                    src="/DavinTrade_Logo.jpg"
                    alt="DavinTrade Logo"
                    fill
                    className="object-cover"
                    priority
                  />
                </div>
                <span className="drop-shadow-xs truncate bg-gradient-to-r from-amber-400 via-amber-200 to-amber-500 bg-clip-text font-extrabold text-transparent">
                  DavinTrade
                </span>
              </Link>

              {/* Tier Badge */}
              <Badge
                className={cn(
                  'ml-1 px-1.5 py-0 font-mono text-[9px] font-bold',
                  currentTier === 'PRO'
                    ? 'border-amber-500/40 bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    : 'border-border bg-muted text-muted-foreground'
                )}
              >
                {currentTier === 'PRO' ? t('⚡ PRO') : t('🔒 FREE')}
              </Badge>
            </div>
          </div>
        )}

        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleCollapse}
          className={cn(
            'h-8 w-8 shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground',
            isCollapsed && 'mx-auto'
          )}
          title={isCollapsed ? t('Expand Sidebar') : t('Collapse Sidebar')}
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </Button>
      </div>

      <ScrollArea className="flex-1 py-3">
        {/* Main Navigation Menu */}
        <nav className="grid gap-1 px-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href;
            const explore = presentationMode ? item.explore : undefined;
            const itemClassName = cn(
              'h-9 justify-start rounded-xl text-xs font-semibold transition-all',
              isCollapsed && 'justify-center px-0',
              isActive
                ? 'border-[var(--primary)]/40 bg-[var(--primary)]/15 shadow-[var(--primary)]/10 border font-bold text-[var(--primary)] shadow-md'
                : 'text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground'
            );
            const content = (
              <>
                <Icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    !isCollapsed && 'mr-2.5',
                    isActive && 'text-[var(--primary)]'
                  )}
                />
                {!isCollapsed && (
                  <div className="flex min-w-0 flex-1 items-center justify-between">
                    <span className="truncate">{item.label}</span>
                    {Boolean(item.badge) && (
                      <Badge
                        className={cn(
                          'h-4 shrink-0 px-1.5 font-mono text-[9px]',
                          item.isProGated
                            ? 'border-[var(--primary)]/50 bg-[var(--primary)]/10 gap-0.5 text-[var(--primary)]'
                            : 'border-rose-500/40 bg-rose-500/20 text-rose-700 dark:text-rose-300'
                        )}
                      >
                        {item.isProGated && (
                          <Lock className="mr-0.5 inline h-2.5 w-2.5" />
                        )}
                        {item.badge}
                      </Badge>
                    )}
                  </div>
                )}
              </>
            );
            return (
              <Fragment key={item.href}>
                {explore ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className={itemClassName}
                    onClick={() => openExplore(explore)}
                    aria-haspopup="dialog"
                    title={isCollapsed ? item.label : undefined}
                    aria-label={isCollapsed ? item.label : undefined}
                  >
                    {content}
                  </Button>
                ) : (
                  <Button
                    asChild
                    variant={isActive ? 'default' : 'ghost'}
                    className={itemClassName}
                  >
                    <Link
                      prefetch={prefetch}
                      href={item.href}
                      title={isCollapsed ? item.label : undefined}
                      aria-label={isCollapsed ? item.label : undefined}
                    >
                      {content}
                    </Link>
                  </Button>
                )}
                {/* Zoom sits under Notifications: it changes the charts beside
                    it instead of opening a page. */}
                {item.href === '/notifications' && onSelectZoomProfile && (
                  <ZoomMenu
                    activeProfileId={zoomProfileId}
                    onSelectProfile={onSelectZoomProfile}
                    isCollapsed={isCollapsed}
                  />
                )}
              </Fragment>
            );
          })}
        </nav>

        {/* A signed-out visitor has no account to manage and no conversations. */}
        {!presentationMode && (
          <>
            {/* Management Navigation */}
            <div className="mt-4 px-2.5">
              {!isCollapsed && (
                <h3 className="mb-2 truncate px-2 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                  {t('nav.management_header', 'MANAGEMENT')}
                </h3>
              )}
              <nav className="grid gap-1">
                {managementNavItems.map((item, index) => {
                  const Icon = item.icon;
                  const isActive = pathname.startsWith(item.href);
                  return (
                    <Button
                      key={index}
                      asChild
                      variant="ghost"
                      className={cn(
                        'h-8.5 justify-start rounded-xl text-xs font-medium transition-all',
                        isCollapsed && 'justify-center px-0',
                        isActive
                          ? 'border-[var(--primary)]/30 bg-[var(--primary)]/10 border font-bold text-[var(--primary)]'
                          : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground'
                      )}
                    >
                      <Link
                        prefetch={prefetch}
                        href={item.href}
                        title={isCollapsed ? item.label : undefined}
                        aria-label={isCollapsed ? item.label : undefined}
                      >
                        <Icon
                          className={cn(
                            'h-3.5 w-3.5 shrink-0 text-muted-foreground',
                            !isCollapsed && 'mr-2'
                          )}
                        />
                        {!isCollapsed && (
                          <span className="truncate text-[11px]">
                            {item.label}
                          </span>
                        )}
                      </Link>
                    </Button>
                  );
                })}
              </nav>
            </div>

            {/* Sessions Section: the trader's real conversations (build step 7 part 9) */}
            <div className="mt-4 px-2.5">
              {!isCollapsed && (
                <h3 className="mb-2 truncate px-2 text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground">
                  {t('nav.sessions_header', 'SESSIONS')}
                </h3>
              )}
              <ThreadList
                collapsed={isCollapsed}
                tier={currentTier === 'PRO' ? 'PRO' : 'FREE'}
                demo={demo}
              />
            </div>
          </>
        )}
      </ScrollArea>

      {presentationMode ? (
        /* Guest Footer: the way back in for a visitor who has an account */
        <div
          data-testid="sidebar-guest-footer"
          className="shrink-0 border-t border-sidebar-border bg-sidebar p-2.5"
        >
          {isCollapsed ? (
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-9 w-full rounded-xl p-0"
            >
              <Link
                prefetch={prefetch}
                href={previewLoginHref(pathname)}
                onClick={countSignInIntent}
                title={t('terminalAds.sidebar.sign_in')}
                aria-label={t('terminalAds.sidebar.sign_in')}
              >
                <LogIn className="h-4 w-4 text-[var(--primary)] rtl:-scale-x-100" />
              </Link>
            </Button>
          ) : (
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-sidebar-border bg-sidebar-accent/30 p-2 shadow-inner">
              <Badge className="min-w-0 gap-1 border-border bg-muted text-[10px] font-bold text-muted-foreground">
                <UserRound className="h-3 w-3 shrink-0" />
                <span className="truncate">
                  {t('terminalAds.sidebar.guest')}
                </span>
              </Badge>
              <Button
                asChild
                size="sm"
                className="h-8 shrink-0 text-xs font-bold"
              >
                <Link
                  prefetch={prefetch}
                  href={previewLoginHref(pathname)}
                  onClick={countSignInIntent}
                >
                  {t('terminalAds.sidebar.sign_in')}
                </Link>
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Action Section: PNG Download + Upgrade CTA */}
          <div className="shrink-0 space-y-2 border-t border-sidebar-border bg-sidebar p-2.5">
            {currentTier === 'FREE' && (
              <Link
                prefetch={prefetch}
                href="/pricing"
                title={isCollapsed ? t('Upgrade to PRO') : undefined}
                aria-label={isCollapsed ? t('Upgrade to PRO') : undefined}
              >
                {/* Icon-only on the collapsed rail: the label overflowed 64px. */}
                <Button
                  size="sm"
                  className={cn(
                    'h-8 w-full bg-gradient-to-r from-amber-500 to-amber-600 text-xs font-extrabold text-slate-950 shadow-md shadow-amber-500/20 hover:from-amber-400 hover:to-amber-500',
                    isCollapsed && 'px-0'
                  )}
                >
                  <Sparkles
                    className={cn(
                      'h-3.5 w-3.5 fill-black',
                      !isCollapsed && 'mr-1.5'
                    )}
                  />
                  {!isCollapsed && t('Upgrade to PRO')}
                </Button>
              </Link>
            )}

            {/* The two PRO feature pages. Locked (frosted glass + padlock) on the
            FREE workbench; see components/sidebar/pro-feature-links.tsx. */}
            <ProFeatureLinks
              locked={currentTier === 'FREE'}
              isCollapsed={isCollapsed}
            />

            {/*
          PRO gets a plain anchor so the browser drives the download -- same
          pattern as the affiliate resource download. FREE gets the same
          locked frosted-glass treatment as the two ProFeatureLinks cards
          above (components/sidebar/pro-feature-links.tsx), so all three
          locked cards read as one consistent "what PRO unlocks" affordance
          instead of PNG Download's own plain outlined/two-line style. The
          real refusal happens server-side at the route either way.
        */}
            {currentTier === 'PRO' ? (
              <Button
                asChild
                variant="outline"
                size="sm"
                className={cn(
                  'border-[var(--primary)]/30 bg-[var(--primary)]/5 shadow-xs hover:border-[var(--primary)]/60 hover:bg-[var(--primary)]/15 h-auto w-full flex-col justify-center rounded-xl py-2 text-center transition-all',
                  isCollapsed && 'p-2'
                )}
              >
                {/* A plain anchor, not <Link>: the route answers 307 to R2, and a Link
                    prefetch follows it with fetch(), which the CSP connect-src refuses. */}
                <a href="/api/chart/download" aria-label={t('PNG Download')}>
                  {!isCollapsed ? (
                    <div className="flex min-w-0 flex-col items-center">
                      <span className="flex items-center gap-1.5 truncate text-xs font-bold text-[var(--primary)]">
                        <Download className="h-3.5 w-3.5 shrink-0" />
                        {t('PNG Download')}
                      </span>
                      <span className="mt-0.5 truncate font-mono text-[9px] text-muted-foreground">
                        {t('Matplotlib 2-Panel Vision Render')}
                      </span>
                    </div>
                  ) : (
                    <Download className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                  )}
                </a>
              </Button>
            ) : isCollapsed ? (
              <Button
                asChild
                variant="outline"
                size="sm"
                className="h-9 w-full rounded-xl p-0"
              >
                <Link
                  prefetch={prefetch}
                  href="/pricing"
                  title={`${t('PNG Download')} -- ${t('Upgrade to PRO')}`}
                  aria-label={`${t('PNG Download')} -- ${t('Upgrade to PRO')}`}
                >
                  <Lock className="h-4 w-4 text-[var(--primary)]" />
                </Link>
              </Button>
            ) : (
              <Link
                prefetch={prefetch}
                href="/pricing"
                aria-label={`${t('PNG Download')} -- ${t('Upgrade to PRO')}`}
                className="group relative block overflow-hidden rounded-xl border border-sidebar-border shadow-sm"
              >
                {/* The real label, visible but frosted -- it shows what PRO unlocks. */}
                <span
                  aria-hidden="true"
                  className="flex min-h-10 select-none items-center justify-center px-2 py-2 text-center text-xs font-bold text-sidebar-foreground blur-[1.5px]"
                >
                  <Download className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                  {t('PNG Download')}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute inset-0 flex items-center justify-center gap-1.5 backdrop-blur-[2px] transition-colors',
                    'bg-white/45 group-hover:bg-white/60 dark:bg-slate-950/45 dark:group-hover:bg-slate-950/60'
                  )}
                >
                  <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  <span className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                    {t('Upgrade to PRO')}
                  </span>
                </span>
              </Link>
            )}
          </div>

          {/* User Profile Footer */}
          <div className="shrink-0 border-t border-sidebar-border bg-sidebar p-2.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <div
                  className={cn(
                    'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl border border-sidebar-border bg-sidebar-accent/30 p-2 shadow-inner transition-colors hover:bg-sidebar-accent',
                    isCollapsed && 'justify-center border-0 bg-transparent p-1'
                  )}
                >
                  <Avatar className="h-7 w-7 shrink-0 ring-1 ring-amber-500/40">
                    <AvatarImage src={session?.user?.image || undefined} />
                    <AvatarFallback className="bg-muted text-xs text-muted-foreground">
                      {userInitials}
                    </AvatarFallback>
                  </Avatar>
                  {!isCollapsed && (
                    <div className="flex flex-1 flex-col overflow-hidden">
                      <span className="truncate text-xs font-bold text-sidebar-foreground">
                        {userName}
                      </span>
                      <span
                        className={cn(
                          'flex items-center gap-1 truncate text-[10px] font-bold',
                          currentTier === 'PRO'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-muted-foreground'
                        )}
                      >
                        <ShieldCheck className="h-3 w-3 shrink-0" />
                        {currentTier === 'PRO' ? t('Pro Plan') : t('Free Plan')}
                      </span>
                    </div>
                  )}
                  {!isCollapsed && (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                </div>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-48 border-sidebar-border bg-popover text-xs text-popover-foreground">
                <DropdownMenuLabel className="font-bold text-amber-600 dark:text-amber-400">
                  {t('Account Options')}
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-border" />
                <DropdownMenuItem asChild>
                  <Link
                    prefetch={prefetch}
                    href="/settings/profile"
                    className="cursor-pointer"
                  >
                    {t('Profile Settings')}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link
                    prefetch={prefetch}
                    href="/settings/security"
                    className="cursor-pointer"
                  >
                    {t('Security & 2FA')}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link
                    prefetch={prefetch}
                    href="/settings/billing"
                    className="cursor-pointer"
                  >
                    {t('Billing & Invoices')}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-border" />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="flex cursor-pointer items-center text-rose-600 dark:text-rose-400"
                >
                  <LogOut className="mr-1.5 h-3.5 w-3.5" /> {t('Log out')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </>
      )}

      {presentationMode && !onOpenExplore ? (
        <ExploreSheet
          topic={exploreTopic}
          onClose={() => setExploreTopic(null)}
        />
      ) : null}
    </aside>
  );
}
