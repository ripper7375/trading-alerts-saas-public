'use client';

/**
 * ZoomMenu — the sidebar's "Zoom" item: a submenu, opening beside the sidebar,
 * of the three timeframe profiles of the stacked charts. The profile on screen
 * carries a green check.
 *
 * The profiles hang from a tree line whose stem leaves the middle row, which
 * the menu centres on the "Zoom" item.
 *
 * @module components/sidebar/zoom-menu
 */

import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Check, ChevronRight, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ZOOM_PROFILES,
  isViewOnlyPair,
  timeframePairLabel,
  type ZoomProfileId,
} from '@/lib/charts/zoom-profiles';
import { useLocale } from '@/lib/context/locale-context';
import { textDirection } from '@/lib/i18n/languages';
import { cn } from '@/lib/utils';

interface ZoomMenuProps {
  activeProfileId: ZoomProfileId;
  onSelectProfile: (id: ZoomProfileId) => void;
  /** The sidebar is on its icon rail. */
  isCollapsed?: boolean;
}

export function ZoomMenu({
  activeProfileId,
  onSelectProfile,
  isCollapsed = false,
}: ZoomMenuProps): React.JSX.Element {
  const { t, language } = useLocale();
  const dir = textDirection(language);
  const label = t('nav.zoom', 'Zoom');
  const middle = Math.floor(ZOOM_PROFILES.length / 2);
  const last = ZOOM_PROFILES.length - 1;

  return (
    <DropdownMenu dir={dir}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          data-testid="zoom-menu-trigger"
          title={isCollapsed ? label : undefined}
          aria-label={isCollapsed ? label : undefined}
          className={cn(
            'h-9 w-full justify-start rounded-xl text-xs font-semibold text-sidebar-foreground/80 transition-all hover:bg-sidebar-accent hover:text-sidebar-foreground data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-foreground',
            isCollapsed && 'justify-center px-0'
          )}
        >
          <Search
            className={cn('h-4 w-4 shrink-0', !isCollapsed && 'me-2.5')}
          />
          {!isCollapsed && (
            <span className="flex min-w-0 flex-1 items-center justify-between">
              <span className="truncate">{label}</span>
              <ChevronRight
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
              />
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        // the workspace panels stay left to right in every language, so
        // the sidebar is on the left and the tree faces left
        side="right"
        align="center"
        sideOffset={14}
        data-testid="zoom-menu"
        className="border-sidebar-border bg-popover py-1.5 pl-0 pr-1.5 text-popover-foreground shadow-2xl"
      >
        <DropdownMenuRadioGroup
          aria-label={t('charts.zoom.menu_label', 'Timeframe profile')}
          value={activeProfileId}
          onValueChange={(value) => onSelectProfile(value as ZoomProfileId)}
        >
          {ZOOM_PROFILES.map((profile, index) => {
            const mode = isViewOnlyPair(profile.upper, profile.lower)
              ? t('charts.zoom.view_only', 'View Only')
              : t('charts.zoom.full_functionalities', 'Full Functionalities');
            return (
              <DropdownMenuPrimitive.RadioItem
                key={profile.id}
                value={profile.id}
                data-testid={`zoom-profile-${profile.id}`}
                className="group relative flex h-9 cursor-pointer select-none items-center gap-1.5 pl-6 outline-none"
              >
                {/* the tree line: trunk, this row's branch, and the stem */}
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute left-3 w-px bg-muted-foreground/60',
                    index === 0 && 'bottom-0 top-1/2',
                    index > 0 && index < last && 'inset-y-0',
                    index === last && 'bottom-1/2 top-0'
                  )}
                />
                <span
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 h-px w-2.5 bg-muted-foreground/60"
                />
                {index === middle && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-1/2 h-px w-3 bg-muted-foreground/60"
                  />
                )}
                <span className="flex h-full flex-1 items-center gap-1.5 rounded-sm px-1.5 py-1 transition-colors group-data-[highlighted]:bg-accent group-data-[highlighted]:text-accent-foreground">
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                    <DropdownMenuPrimitive.ItemIndicator>
                      <Check
                        aria-hidden="true"
                        strokeWidth={3.5}
                        className="h-4 w-4 text-emerald-500"
                      />
                    </DropdownMenuPrimitive.ItemIndicator>
                  </span>
                  <span className="whitespace-nowrap text-[13px] font-medium text-foreground group-data-[state=checked]:font-bold group-data-[highlighted]:text-accent-foreground">
                    <bdi>
                      {timeframePairLabel(profile.upper, profile.lower)}
                    </bdi>{' '}
                    ({mode})
                  </span>
                </span>
              </DropdownMenuPrimitive.RadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
