'use client';

import { Check, Minus } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  POST_PREVIEW_MODAL_DELAY_MS,
  markPostPreviewModalSeen,
  shouldShowPostPreviewModal,
} from '@/lib/ads/post-preview-modal';
import { fillTemplate } from '@/lib/ads/preview-format';
import { useLocale } from '@/lib/context/locale-context';
import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';
import { cn } from '@/lib/utils';

import { useThTrial } from './th-trial-context';
import { TaxExcludedNote } from '@/components/pricing/tax-excluded-note';

/** `window.localStorage` itself throws where storage is blocked. */
function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The trigger of the post-preview comparison on `/free` (plan TA-P8). It counts visible time only
 * (a hidden tab or an open upgrade modal pauses the count) and renders nothing until it opens, so it
 * needs no locale or price provider before then.
 */
export function PostPreviewComparisonGate({
  isFreeTier = true,
  suppressed = false,
  aiAnalystEnabled = false,
  delayMs = POST_PREVIEW_MODAL_DELAY_MS,
}: {
  isFreeTier?: boolean;
  /** Another modal is open: wait. */
  suppressed?: boolean;
  /** The server says the AI Analyst is on for everybody. */
  aiAnalystEnabled?: boolean;
  delayMs?: number;
}): React.JSX.Element | null {
  const [isOpen, setIsOpen] = useState(false);
  const visibleMs = useRef(0);
  // once per page load, whatever storage can or cannot hold
  const hasShown = useRef(false);

  useEffect(() => {
    if (suppressed || hasShown.current) return undefined;
    if (!shouldShowPostPreviewModal(isFreeTier, browserStorage())) {
      return undefined;
    }

    let timer: number | null = null;
    let countingSince = 0;

    const pause = (): void => {
      if (timer === null) return;
      window.clearTimeout(timer);
      timer = null;
      visibleMs.current += Date.now() - countingSince;
    };

    const open = (): void => {
      timer = null;
      // another tab may have shown it while this one was waiting
      if (!shouldShowPostPreviewModal(isFreeTier, browserStorage())) return;
      hasShown.current = true;
      markPostPreviewModalSeen(browserStorage());
      setIsOpen(true);
    };

    const resume = (): void => {
      if (timer !== null || document.visibilityState !== 'visible') return;
      countingSince = Date.now();
      timer = window.setTimeout(open, Math.max(0, delayMs - visibleMs.current));
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') resume();
      else pause();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    resume();
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      pause();
    };
  }, [isFreeTier, suppressed, delayMs]);

  const dismiss = useCallback((): void => {
    markPostPreviewModalSeen(browserStorage());
    setIsOpen(false);
  }, []);

  if (!isOpen) return null;
  return (
    <PostPreviewComparisonDialog
      onClose={dismiss}
      aiAnalystEnabled={aiAnalystEnabled}
    />
  );
}

interface PlanLine {
  text: string;
  /** false: a limit of the plan, drawn with a dash instead of a tick */
  included: boolean;
}

function PlanCard({
  name,
  tag,
  price,
  lines,
  highlighted = false,
}: {
  name: string;
  tag: string;
  price: string;
  lines: PlanLine[];
  highlighted?: boolean;
}): React.JSX.Element {
  return (
    <section
      className={cn(
        'flex flex-col gap-3 rounded-xl border p-4',
        highlighted
          ? 'border-amber-500/50 bg-amber-500/5'
          : 'border-border bg-card'
      )}
    >
      <div className="space-y-1">
        <h3 className="text-sm font-bold text-foreground">{name}</h3>
        <p
          className={cn(
            'text-xs font-semibold',
            highlighted
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-muted-foreground'
          )}
        >
          {tag}
        </p>
        <p className="text-lg font-extrabold text-foreground">{price}</p>
      </div>
      <ul className="space-y-2 text-xs leading-relaxed text-foreground">
        {lines.map((line) => (
          <li key={line.text} className="flex items-start gap-2">
            {line.included ? (
              <Check
                aria-hidden="true"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
              />
            ) : (
              <Minus
                aria-hidden="true"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
              />
            )}
            <span>{line.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Free and PRO side by side, with only what each does today (decision Q3): alerts are in-app, there
 * is no Market Comments feed, and the AI Analyst is named only while it is on for everybody.
 */
export function PostPreviewComparisonDialog({
  onClose,
  aiAnalystEnabled = false,
}: {
  onClose: () => void;
  aiAnalystEnabled?: boolean;
}): React.JSX.Element {
  const { t, formatCurrency } = useLocale();
  const thTrial = useThTrial();
  // the admin's SystemConfig PRO price, as charged at checkout
  const {
    regularPrice,
    fourMonthPrice = 0,
    pricingV2 = false,
  } = useAffiliateConfig();

  const freeLines: PlanLine[] = [
    { text: t('terminalAds.freeModal.free_charts'), included: true },
    { text: t('terminalAds.freeModal.free_time'), included: true },
    { text: t('terminalAds.freeModal.free_watermark'), included: false },
    ...(aiAnalystEnabled
      ? [{ text: t('terminalAds.freeModal.free_ai'), included: false }]
      : []),
    { text: t('terminalAds.freeModal.free_alerts'), included: false },
  ];
  const proLines: PlanLine[] = [
    { text: t('terminalAds.freeModal.pro_watermark'), included: true },
    { text: t('terminalAds.freeModal.pro_overlay'), included: true },
    { text: t('terminalAds.freeModal.pro_alerts'), included: true },
    ...(aiAnalystEnabled
      ? [{ text: t('terminalAds.freeModal.pro_ai'), included: true }]
      : []),
    { text: t('terminalAds.freeModal.pro_trial'), included: true },
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        data-testid="post-preview-modal"
        className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none overflow-y-auto rounded-2xl sm:max-w-2xl"
      >
        {/* `pr`, not `pe`: the shared close button stays on the physical right in Arabic and Urdu */}
        <DialogHeader className="space-y-2 pr-6 sm:text-start">
          <DialogTitle className="text-xl font-bold leading-snug text-foreground">
            {t('terminalAds.freeModal.title')}
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            {t('terminalAds.freeModal.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <PlanCard
            name={t('terminalAds.freeModal.free_name')}
            tag={t('terminalAds.freeModal.free_tag')}
            price={formatCurrency(0)}
            lines={freeLines}
          />
          <PlanCard
            name={t('terminalAds.freeModal.pro_name')}
            tag={t('terminalAds.freeModal.pro_tag')}
            price={fillTemplate(
              t(
                pricingV2
                  ? 'terminalAds.freeModal.pro_price_four'
                  : 'terminalAds.freeModal.pro_price'
              ),
              {
                price: formatCurrency(
                  pricingV2 ? fourMonthPrice : regularPrice
                ),
              }
            )}
            lines={proLines}
            highlighted
          />
        </div>

        <p className="text-xs text-muted-foreground">
          {t(
            thTrial
              ? 'terminalAds.end.small_print_th'
              : 'terminalAds.end.small_print'
          )}
        </p>
        <TaxExcludedNote />

        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={onClose}>
            {t('terminalAds.freeModal.continue')}
          </Button>
          <Button
            asChild
            className="bg-gradient-to-r from-amber-500 to-amber-600 font-semibold text-slate-950 shadow-md shadow-amber-500/20 hover:from-amber-400 hover:to-amber-500"
          >
            <Link href="/pricing" onClick={onClose}>
              {t('terminalAds.freeModal.upgrade')}
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
