'use client';

/**
 * MtfTopBar — Unified top toolbar above the dual stacked MTF charts.
 *
 * Implements Proposed Design components:
 * - Component 7: Unified horizontal drawing toolbar (relocated from vertical chart strips)
 * - Component 8: Chart display mode toggles (Bar vs Candlestick)
 * - Component 9: M5 Overlay toggle button (relocated from chart divider)
 *
 * The drawing tools are PRO only: for a FREE user they are shown locked, and a
 * press takes the upgrade path. So are the two line-alert buttons, which are
 * there only while the page passes their callbacks (`isLineAlertsEnabled`).
 *
 * On a view-only timeframe profile (`H1 - M15`, `H4 - H1`) the drawing toolbar
 * and the M5 Overlay button are not there; a `TF Profile : H1 - M15` label
 * takes the toolbar's place. The indicator toggles, the Padlock TF button and
 * the price display modes stay.
 *
 * @module components/charts/mtf/MtfTopBar
 */

import {
  Bell,
  BellPlus,
  MousePointer2,
  Minus,
  TrendingUp,
  Spline,
  MoveDiagonal,
  Ruler,
  Type,
  Trash2,
  BarChart2,
  CandlestickChart,
  EyeOff,
  Lock,
  Unlock,
  Palette,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ComponentType } from 'react';

import type { DrawingType } from '@/components/charts/drawing/types';
import { Button } from '@/components/ui/button';
import { isViewOnlyPair, timeframePairLabel } from '@/lib/charts/zoom-profiles';
import { useLocale } from '@/lib/context/locale-context';
import { cn } from '@/lib/utils';
import { MtfToggle } from './MtfToggle';

export const INDICATOR_ITEMS = [
  {
    id: 'EDT',
    label: 'EDT',
    key: 'charts.indicator.edt',
    fullName: 'Equal Distance Trendline',
  },
  {
    id: 'USP',
    label: 'USP',
    key: 'charts.indicator.usp',
    fullName: 'Ultra Smooth Price',
  },
  { id: 'FT', label: 'FT', key: 'charts.indicator.ft', fullName: 'Fractal' },
  {
    id: 'SR',
    label: 'SR',
    key: 'charts.indicator.sr',
    fullName: 'Support and Resistance',
  },
  { id: 'ZZ', label: 'ZZ', key: 'charts.indicator.zz', fullName: 'Zigzag' },
] as const;

export type IndicatorId = (typeof INDICATOR_ITEMS)[number]['id'];

export interface MtfTopBarProps {
  activeTool: DrawingType | null;
  onSelectTool: (tool: DrawingType | null) => void;
  onDeleteSelected?: () => void;
  /** Whether a drawing of either pane is selected. */
  hasSelection?: boolean;
  /** Opens the style editor of the selected drawing. */
  onEditStyle?: () => void;
  /** Opens the alert dialog for the selected drawing. Omitted, no button. */
  onAddAlert?: (() => void) | undefined;
  /** Whether the selected drawing can take a line alert. */
  canAddAlert?: boolean;
  /** Shows or hides the alerts list of the active chart. Omitted, no button. */
  onToggleAlerts?: (() => void) | undefined;
  /** Whether that list shows. */
  alertsOpen?: boolean;
  /** A FREE user's press on a locked tool. Omitted, the pricing page opens. */
  onUpgrade?: (() => void) | undefined;
  priceMode: 'CANDLE' | 'BAR' | 'HIDE';
  onPriceModeChange: (mode: 'CANDLE' | 'BAR' | 'HIDE') => void;
  isPro: boolean;
  mtfEnabled: boolean;
  mtfLoading?: boolean;
  onToggleMtf: (enabled: boolean) => void;
  /** Active indicators (multi-select) */
  activeIndicators?: IndicatorId[];
  onToggleIndicator?: (id: IndicatorId) => void;
  /** Timeframe timeline sync state between the upper and lower panes */
  isTfLocked?: boolean;
  onToggleTfLock?: () => void;
  /** Timeframes of the two panes. An `H1` or `H4` pane makes the bar view-only. */
  upperTimeframe?: string;
  lowerTimeframe?: string;
}

interface ToolItem {
  id: DrawingType | null;
  icon: ComponentType<{ className?: string }>;
  key: string;
  fallback: string;
}

const TOOLS: ToolItem[] = [
  {
    id: null,
    icon: MousePointer2,
    key: 'charts.drawing.select_cursor',
    fallback: 'Select / cursor',
  },
  {
    id: 'HLINE',
    icon: Minus,
    key: 'charts.drawing.tool_hline',
    fallback: 'Horizontal Line',
  },
  {
    id: 'TRENDLINE',
    icon: TrendingUp,
    key: 'charts.drawing.tool_trendline',
    fallback: 'Trendline',
  },
  {
    id: 'CHANNEL',
    icon: Spline,
    key: 'charts.drawing.tool_channel',
    fallback: 'Parallel Channel',
  },
  {
    id: 'FIB_RETRACE',
    icon: Ruler,
    key: 'charts.drawing.tool_fib_retrace',
    fallback: 'Fib Retracement',
  },
  {
    id: 'FIB_EXT',
    icon: MoveDiagonal,
    key: 'charts.drawing.tool_fib_ext',
    fallback: 'Fib Extension',
  },
  {
    id: 'TEXT',
    icon: Type,
    key: 'charts.drawing.tool_text',
    fallback: 'Text',
  },
];

export function MtfTopBar({
  activeTool,
  onSelectTool,
  onDeleteSelected,
  hasSelection = false,
  onEditStyle,
  onAddAlert,
  canAddAlert = false,
  onToggleAlerts,
  alertsOpen = false,
  onUpgrade,
  priceMode,
  onPriceModeChange,
  isPro,
  mtfEnabled,
  mtfLoading = false,
  onToggleMtf,
  activeIndicators = [],
  onToggleIndicator,
  isTfLocked = false,
  onToggleTfLock,
  upperTimeframe = 'M15',
  lowerTimeframe = 'M5',
}: MtfTopBarProps): React.JSX.Element {
  const { t } = useLocale();
  const router = useRouter();
  const upgrade = onUpgrade ?? (() => router.push('/pricing'));
  /** The name of a tool as a FREE user reads it. */
  const lockedName = (tool: string): string =>
    t(
      'charts.drawing.tool_pro_locked',
      '{tool}: a PRO feature — upgrade to unlock'
    ).replace('{tool}', tool);
  const editStyleName = t('charts.drawing.edit_style', 'Edit style');
  const editStyleLabel = isPro ? editStyleName : lockedName(editStyleName);
  const addAlertName = t('charts.add_price_alert', 'Add price alert');
  const addAlertLabel = isPro ? addAlertName : lockedName(addAlertName);
  const alertsName = t('charts.drawing.alerts', 'Alerts');
  const alertsLabel = isPro ? alertsName : lockedName(alertsName);
  const lockBadge = (
    <Lock
      aria-hidden="true"
      className="absolute bottom-0.5 end-0.5 h-2.5 w-2.5 text-amber-500"
    />
  );
  const viewOnly = isViewOnlyPair(upperTimeframe, lowerTimeframe);
  /** `{upper}` and `{lower}` of a sentence about the two panes. */
  const withPanes = (text: string): string =>
    text.replace('{upper}', upperTimeframe).replace('{lower}', lowerTimeframe);

  return (
    <div className="backdrop-blur-xs scrollbar-none z-10 flex h-10 shrink-0 items-center justify-between gap-1.5 overflow-x-auto overflow-y-hidden border-b border-border/80 bg-card/60 px-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {viewOnly ? (
        // the view-only profile's name, where the drawing toolbar is on M15 - M5
        <div
          data-testid="tf-profile-label"
          title={t('charts.zoom.view_only', 'View Only')}
          className="shadow-xs flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border border-border/70 bg-background/90 px-3 text-[13px] font-bold text-foreground"
        >
          {t('charts.zoom.tf_profile_label', 'TF Profile : {profile}').replace(
            '{profile}',
            timeframePairLabel(upperTimeframe, lowerTimeframe)
          )}
        </div>
      ) : (
        /* Component 7: Unified Horizontal Drawing Toolbar */
        <div className="shadow-xs flex shrink-0 items-center gap-0.5 rounded-lg border border-border/70 bg-background/90 p-0.5">
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            const isActive = activeTool === tool.id;
            // the cursor draws nothing, so it is not locked
            const locked = !isPro && tool.id !== null;
            const name = t(tool.key, tool.fallback);
            const label = locked ? lockedName(name) : name;
            return (
              <Button
                key={tool.id ?? 'select'}
                variant="ghost"
                size="icon"
                className={cn(
                  'h-7 w-7 rounded-md text-muted-foreground transition-all hover:bg-muted/60 hover:text-foreground',
                  isActive &&
                    'shadow-xs border border-[#2962FF] bg-[#2962FF]/20 font-bold text-[#2962FF] dark:text-blue-400',
                  locked && 'relative'
                )}
                onClick={() => (locked ? upgrade() : onSelectTool(tool.id))}
                title={label}
                aria-label={label}
              >
                <Icon className="h-3.5 w-3.5" />
                {locked && lockBadge}
              </Button>
            );
          })}
          {onDeleteSelected && (
            <>
              <div className="mx-0.5 h-4 w-px bg-border/60" />
              {onEditStyle && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative h-7 w-7 rounded-md text-muted-foreground transition-all hover:bg-muted/60 hover:text-foreground"
                  onClick={isPro ? onEditStyle : upgrade}
                  disabled={isPro && !hasSelection}
                  title={editStyleLabel}
                  aria-label={editStyleLabel}
                >
                  <Palette className="h-3.5 w-3.5" />
                  {!isPro && lockBadge}
                </Button>
              )}
              {onAddAlert && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative h-7 w-7 rounded-md text-muted-foreground transition-all hover:bg-muted/60 hover:text-foreground"
                  onClick={isPro ? onAddAlert : upgrade}
                  disabled={isPro && !canAddAlert}
                  title={addAlertLabel}
                  aria-label={addAlertLabel}
                >
                  <BellPlus className="h-3.5 w-3.5" />
                  {!isPro && lockBadge}
                </Button>
              )}
              {onToggleAlerts && (
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn(
                    'relative h-7 w-7 rounded-md text-muted-foreground transition-all hover:bg-muted/60 hover:text-foreground',
                    isPro &&
                      alertsOpen &&
                      'shadow-xs border border-[#2962FF] bg-[#2962FF]/20 font-bold text-[#2962FF] dark:text-blue-400'
                  )}
                  onClick={isPro ? onToggleAlerts : upgrade}
                  title={alertsLabel}
                  aria-label={alertsLabel}
                  aria-pressed={isPro ? alertsOpen : undefined}
                >
                  <Bell className="h-3.5 w-3.5" />
                  {!isPro && lockBadge}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 rounded-md text-muted-foreground transition-all hover:bg-destructive/15 hover:text-destructive"
                onClick={onDeleteSelected}
                title={t('charts.drawing.delete_selected', 'Delete selected')}
                aria-label={t(
                  'charts.drawing.delete_selected',
                  'Delete selected'
                )}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          )}
          {!isPro && (
            <span
              data-testid="drawing-tools-pro-badge"
              className="mx-0.5 shrink-0 rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-700 dark:text-amber-400"
            >
              PRO
            </span>
          )}
        </div>
      )}

      {/* Indicators (EDT, USP, FT, SR, ZZ) + Padlock TF Timeline Sync */}
      <div className="flex shrink-0 items-center gap-1">
        {/* Indicators Multi-select Toggle Group */}
        <div className="shadow-xs flex items-center gap-0.5 rounded-lg border border-border/70 bg-background/90 p-0.5">
          {INDICATOR_ITEMS.map((ind) => {
            const isActive = activeIndicators.includes(ind.id);
            const title = `${ind.id} : ${t(ind.key, ind.fullName)}`;
            return (
              <Button
                key={ind.id}
                variant="ghost"
                size="sm"
                className={cn(
                  'h-7 rounded-md px-1.5 font-mono text-[10.5px] font-semibold transition-all',
                  isActive
                    ? 'shadow-xs border border-[#2962FF] bg-[#2962FF]/20 font-bold text-[#2962FF] dark:text-blue-400'
                    : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
                )}
                onClick={() => onToggleIndicator?.(ind.id)}
                title={title}
                aria-label={title}
                aria-pressed={isActive}
              >
                {ind.label}
              </Button>
            );
          })}
        </div>

        {/* Padlock TF Button: Sync timeline of the two panes */}
        <div className="shadow-xs flex items-center rounded-lg border border-border/70 bg-background/90 p-0.5">
          <Button
            variant="ghost"
            size="sm"
            className={cn(
              'h-7 gap-1 rounded-md px-1.5 font-mono text-[11px] transition-all',
              isTfLocked
                ? 'shadow-xs border border-[#2962FF] bg-[#2962FF]/20 font-bold text-[#2962FF] dark:text-blue-400'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            )}
            onClick={onToggleTfLock}
            title={withPanes(
              isTfLocked
                ? t(
                    'charts.tf_sync.lock_active',
                    'Timeline Sync Active ({upper} & {lower} synced) - Click to unlock'
                  )
                : t(
                    'charts.tf_sync.unlock_inactive',
                    'Sync Timeline ({upper} & {lower}) - Click to lock'
                  )
            )}
            aria-label={t(
              'charts.tf_sync.aria_label',
              'Toggle Timeframe Timeline Sync'
            )}
            aria-pressed={isTfLocked}
          >
            {isTfLocked ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
            <span className="text-[10.5px] font-bold">TF</span>
          </Button>
        </div>
      </div>

      {/* Right controls: Component 8 (View Mode) + Component 9 (M5 Overlay) */}
      <div className="flex shrink-0 items-center gap-1.5">
        {/* Component 8: Price Display Mode (Bar vs Candle) */}
        <div className="shadow-xs flex items-center rounded-lg border border-border/70 bg-background/90 p-0.5">
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              'h-7 w-7 rounded-md text-muted-foreground transition-all hover:bg-muted/60 hover:text-foreground',
              priceMode === 'BAR' &&
                'shadow-xs border border-[#2962FF] bg-[#2962FF]/20 font-bold text-[#2962FF] dark:text-blue-400'
            )}
            onClick={() => onPriceModeChange('BAR')}
            title={t('charts.mode.bar', 'Price Bar Mode')}
            aria-label={t('charts.mode.bar', 'Price Bar Mode')}
          >
            <BarChart2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              'h-7 w-7 rounded-md text-muted-foreground transition-all hover:bg-muted/60 hover:text-foreground',
              priceMode === 'CANDLE' &&
                'shadow-xs border border-[#2962FF] bg-[#2962FF]/20 font-bold text-[#2962FF] dark:text-blue-400'
            )}
            onClick={() => onPriceModeChange('CANDLE')}
            title={t('charts.mode.candle', 'Price Candle Mode')}
            aria-label={t('charts.mode.candle', 'Price Candle Mode')}
          >
            <CandlestickChart className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn(
              'h-7 w-7 rounded-md text-muted-foreground transition-all hover:bg-muted/60 hover:text-foreground',
              priceMode === 'HIDE' &&
                'shadow-xs border border-[#2962FF] bg-[#2962FF]/20 font-bold text-[#2962FF] dark:text-blue-400'
            )}
            onClick={() => onPriceModeChange('HIDE')}
            title={t('charts.mode.hide', 'Hide Price Mode')}
            aria-label={t('charts.mode.hide', 'Hide Price Mode')}
          >
            <EyeOff className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Component 9: M5 Overlay Button (M15 - M5 only) */}
        {!viewOnly && (
          <MtfToggle
            isPro={isPro}
            enabled={mtfEnabled}
            isLoading={mtfLoading}
            onToggle={onToggleMtf}
          />
        )}
      </div>
    </div>
  );
}
