'use client';

/**
 * "Remaining Time on PRO Plan" meter for /usage (design doc §4.5 and §4.11).
 *
 * Shown only to a user on a Reseller-code plan. It counts down to the plan's
 * end date and says plainly that PRO stays on until the next automatic plan
 * check, so a user who reaches zero is not surprised.
 *
 * No display text lives here: every sentence arrives in `labels`, resolved by
 * the server page from the dictionary; unit words come from `Intl`.
 * Display-only: nothing may gate access on it (AD-14).
 *
 * @module components/usage/pro-plan-countdown
 */
import { Timer } from 'lucide-react';
import Link from 'next/link';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { fillTemplate } from '@/lib/ads/preview-format';
import type { ActiveProCountdownSnapshot } from '@/lib/billing/pro-countdown/types';
import { useLocale } from '@/lib/context/locale-context';
import { cn } from '@/lib/utils';

import {
  formatAddedAmount,
  formatDuration,
  formatSegments,
} from './pro-countdown-format';
import { ProTimePushBridge } from './pro-time-push-bridge';
import { useProCountdown } from './use-pro-countdown';

export interface ProPlanCountdownLabels {
  title: string;
  note: string;
  /** Contains `{time}`. */
  accessUntil: string;
  ended: string;
  switching: string;
  /** Contains `{amount}`. */
  added: string;
  dateChanged: string;
  stale: string;
  /** Contains `{duration}`. */
  ariaLabel: string;
  endsOn: string;
  expiringChip: string;
  redeemCta: string;
}

export function ProPlanCountdown({
  initialSnapshot,
  labels,
  push = false,
}: {
  initialSnapshot: ActiveProCountdownSnapshot;
  labels: ProPlanCountdownLabels;
  /** Listen for the server's "re-read now" signal (Phase 3); polling stays on. */
  push?: boolean;
}): React.JSX.Element {
  const { language, formatDateTime } = useLocale();
  const view = useProCountdown(initialSnapshot);
  const { snapshot, phase } = view;

  const segments = formatSegments(language, view.breakdown);
  const ariaLabel = fillTemplate(labels.ariaLabel, {
    duration: formatDuration(language, view.breakdown),
  });

  const showAccessLine = phase === 'EXPIRING' || phase === 'ENDED';
  const showLink = phase !== 'RUNNING';

  // One polite region: the added chip, else the date-changed note, else the
  // message of the phase the plan is in (empty while it is simply running).
  let announcement = '';
  if (view.added) {
    announcement = fillTemplate(labels.added, {
      amount: formatAddedAmount(language, view.added.amount),
    });
  } else if (view.dateChanged) {
    announcement = labels.dateChanged;
  } else if (phase === 'ENDED') {
    announcement = labels.ended;
  } else if (phase === 'SWITCHING') {
    announcement = labels.switching;
  }

  return (
    <Card
      className="bg-white dark:bg-gray-800"
      data-testid="pro-countdown"
      data-phase={phase}
    >
      {push && <ProTimePushBridge onSignal={view.wake} />}
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-gray-600 dark:text-gray-400">
          {labels.title}
        </CardTitle>
        <Timer className="h-5 w-5 text-gray-400" aria-hidden="true" />
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        <div
          role="timer"
          aria-live="off"
          aria-label={ariaLabel}
          className="flex flex-wrap items-start gap-x-2 gap-y-1 text-gray-900 dark:text-white"
        >
          {segments.map((segment, index) => (
            <div key={segment.unit} className="flex items-start gap-x-2">
              {index > 0 && (
                <span
                  data-testid="pro-countdown-separator"
                  aria-hidden="true"
                  className="pt-0.5 text-2xl font-bold text-gray-400"
                >
                  :
                </span>
              )}
              <div
                data-testid={`pro-countdown-segment-${segment.unit}`}
                className={cn(
                  'flex min-w-12 flex-col items-center',
                  segment.dim && 'opacity-40'
                )}
              >
                <span className="text-2xl font-bold tabular-nums">
                  {segment.digits}
                </span>
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {segment.label}
                </span>
              </div>
            </div>
          ))}
        </div>

        <p className="flex flex-wrap items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          <span>{labels.endsOn}</span>
          <time dateTime={snapshot.endsAt} className="font-medium">
            {formatDateTime(snapshot.endsAt)}
          </time>
          {phase === 'EXPIRING' && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
              {labels.expiringChip}
            </span>
          )}
        </p>

        {phase === 'RUNNING' && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {labels.note}
          </p>
        )}

        {showAccessLine && (
          <p className="text-xs text-gray-600 dark:text-gray-300">
            {fillTemplate(labels.accessUntil, {
              time: formatDateTime(snapshot.accessEndsAt),
            })}
          </p>
        )}

        <p
          role="status"
          aria-live="polite"
          className={cn(
            'text-sm font-medium',
            view.added
              ? 'text-green-700 motion-safe:transition-opacity dark:text-green-400'
              : 'text-gray-800 dark:text-gray-100'
          )}
        >
          {announcement}
        </p>

        {view.stale && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {labels.stale}
          </p>
        )}

        {showLink && (
          <Link
            href="/redeem"
            className="inline-flex text-sm font-medium text-blue-600 underline-offset-2 hover:underline dark:text-blue-400"
          >
            {labels.redeemCta}
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
