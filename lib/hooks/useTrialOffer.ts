'use client';

/**
 * What the pricing page may say about the 7-day free trial to this visitor.
 *
 * - `eligible`: a visitor who is not signed in, or a signed-in account that never
 *   used a trial and never subscribed (the card checkout attaches the trial to
 *   exactly these). The server decides for an account: `trial.eligibleForCardTrial`
 *   of GET /api/subscription.
 * - `in_trial`: an account whose trial is running, with the instant it ends, and
 *   whether a card subscription is behind it (only then is there anything to
 *   cancel: a LINE or free sample trial has none).
 * - `none`: everyone else (no right to the trial, or a trial that has already
 *   ended), and any case where the answer could not be read. The page then
 *   says nothing about the trial.
 *
 * @module lib/hooks/useTrialOffer
 */

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';

export type TrialOffer =
  | { phase: 'loading' }
  | { phase: 'none' }
  | { phase: 'eligible' }
  | { phase: 'in_trial'; endsAt: Date; hasCardSubscription: boolean };

/** The part of the GET /api/subscription answer this reads. */
export interface TrialOfferSource {
  displayState?: string | null;
  subscription?: {
    trialEnd?: string | null;
    provider?: string | null;
  } | null;
  trial?: {
    status?: string | null;
    endsAt?: string | null;
    eligibleForCardTrial?: boolean;
  } | null;
}

export function trialOfferFrom(
  source: TrialOfferSource,
  now: number = Date.now()
): TrialOffer {
  if (source.trial?.eligibleForCardTrial === true) return { phase: 'eligible' };

  const trialing =
    source.displayState === 'TRIALING' || source.trial?.status === 'ACTIVE';
  const end = source.subscription?.trialEnd ?? source.trial?.endsAt ?? null;
  if (trialing && end) {
    const endsAt = new Date(end);
    // A trial whose end has passed has nothing left to show or to cancel.
    if (endsAt.getTime() > now) {
      const hasCardSubscription =
        source.subscription?.provider === 'STRIPE' ||
        Boolean(source.subscription?.trialEnd);
      return { phase: 'in_trial', endsAt, hasCardSubscription };
    }
  }
  return { phase: 'none' };
}

export function useTrialOffer(): TrialOffer {
  const { status } = useSession();
  const [offer, setOffer] = useState<TrialOffer>({ phase: 'loading' });

  useEffect(() => {
    if (status === 'loading') return;
    if (status !== 'authenticated') {
      setOffer({ phase: 'eligible' });
      return;
    }

    let cancelled = false;
    fetch('/api/subscription')
      .then((response) => {
        if (!response.ok) throw new Error('subscription unavailable');
        return response.json() as Promise<TrialOfferSource>;
      })
      .then((data) => {
        if (!cancelled) setOffer(trialOfferFrom(data, Date.now()));
      })
      .catch(() => {
        if (!cancelled) setOffer({ phase: 'none' });
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  return offer;
}
