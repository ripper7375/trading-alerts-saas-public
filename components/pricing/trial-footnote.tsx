'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { usePlanTerms } from '@/lib/context/plan-terms-context';
import { MarkedText } from '@/components/pricing/marked-text';
import { gmtOffsetLabel } from '@/lib/i18n/format-datetime';
import { useLocale } from '@/lib/context/locale-context';
import type { TrialOffer } from '@/lib/hooks/useTrialOffer';

const DAY_MS = 24 * 60 * 60 * 1000;

const STRESS = 'font-extrabold text-red-600 dark:text-red-400';

/** The clock, once a second, from the first paint in the browser on (null before). */
function useNow(active: boolean): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

/** The line under a paid card's button, for a visitor the card checkout gives the trial. */
export function TrialBadge({
  offer,
}: {
  offer: TrialOffer;
}): React.ReactElement | null {
  const { t } = useLocale();
  if (offer.phase !== 'eligible') return null;
  return (
    <p
      data-testid="trial-badge"
      className="text-center text-xs font-bold text-emerald-700 dark:text-emerald-400"
    >
      {t(
        'pricing.trial_badge',
        '{trialDays}-Day Free Trial for First Time PRO Subscription'
      )}
    </p>
  );
}

/**
 * Under the cards: how to cancel the trial without being charged, and when it
 * ends in the reader's own timezone. Before subscribing the time runs (a trial
 * started now would end seven days from now); once the trial is running it
 * stops at the real end, so it can be checked at any time. Once the trial is
 * over, and for anyone with no right to it, none of this is shown. A running
 * trial with no card subscription (LINE, free sample) has nothing to cancel, so
 * it shows the end date only.
 */
export function TrialFootnote({
  offer,
}: {
  offer: TrialOffer;
}): React.ReactElement | null {
  const { t, formatDateTime, timezone } = useLocale();
  const { trialDays } = usePlanTerms();
  // Running before subscribing; during the trial it only notices the end passing.
  const now = useNow(offer.phase === 'eligible' || offer.phase === 'in_trial');

  if (offer.phase !== 'eligible' && offer.phase !== 'in_trial') return null;
  // The trial has ended while the page was open: nothing left to cancel or to count down to.
  if (
    offer.phase === 'in_trial' &&
    now !== null &&
    offer.endsAt.getTime() <= now
  ) {
    return null;
  }

  const endsAt =
    offer.phase === 'in_trial'
      ? offer.endsAt
      : now === null
        ? null
        : new Date(now + trialDays * DAY_MS);

  const offset = endsAt ? gmtOffsetLabel(endsAt, timezone) : '';
  const when = endsAt
    ? `${formatDateTime(endsAt)}${offset ? ` (${offset})` : ''}`
    : '';

  return (
    <div
      data-testid="trial-footnote"
      className="mx-auto max-w-3xl space-y-1 text-center text-xs text-slate-700 dark:text-slate-300"
    >
      {(offer.phase === 'eligible' || offer.hasCardSubscription) && (
        <p>
          <MarkedText
            text={t(
              'pricing.trial_cancel_hint',
              'You may cancel your PRO plan at any time before the {trialDays}-Day Free Trial ends, without any charge, by clicking **Cancel Plan** here.'
            )}
            render={(part) => (
              <Link
                href="/settings/billing/cancel"
                data-testid="trial-cancel-link"
                className={`${STRESS} uppercase underline-offset-2 hover:underline`}
              >
                {part}
              </Link>
            )}
          />
        </p>
      )}
      {endsAt && (
        <p data-testid="trial-expiry">
          <MarkedText
            text={t(
              offer.phase === 'in_trial'
                ? 'pricing.trial_expires'
                : 'pricing.trial_estimate',
              offer.phase === 'in_trial'
                ? 'Your {trialDays}-Day Free Trial ends on **{datetime}**'
                : 'Estimated {trialDays}-Day Free Trial expiration in your local date/time is **{datetime}**'
            ).replace('{datetime}', when)}
            render={(part) => <span className={STRESS}>{part}</span>}
          />
        </p>
      )}
    </div>
  );
}
