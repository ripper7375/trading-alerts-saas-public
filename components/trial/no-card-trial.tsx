'use client';

/**
 * The no-card trial's small surfaces (WP-B1b).
 *
 * - `NoCardTrialOffer`: the "No card?" block under the card button. It asks the
 *   server (`GET /api/trial/no-card`) and renders only on a yes, so a visitor
 *   outside Thailand, with the flag off, or who already had a trial never sees
 *   it. The server decides; nothing here checks a country.
 * - `TrialOutcomeNotice`: the message for `?trial=<outcome>` that the LINE
 *   callback redirects to on the billing page.
 * - `NoCardTrialBanner`: "Your free trial ends on ..." for a PRO user whose
 *   trial has no Subscription row behind it, with the two ways to keep PRO, and
 *   for a free sample trial the reseller's published contact.
 *
 * @module components/trial/no-card-trial
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

/** The only place the offer may send a visitor. */
const LINE_ORIGIN = 'https://access.line.me';

function isLineUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).origin === LINE_ORIGIN;
  } catch {
    return false;
  }
}

export function NoCardTrialOffer({
  navigate = (url: string) => window.location.assign(url),
}: {
  /** Where to go; tests pass a spy. */
  navigate?: (url: string) => void;
}): React.ReactElement | null {
  const { t } = useLocale();
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch('/api/trial/no-card', {
          cache: 'no-store',
        });
        const body = (await response.json()) as { available?: unknown };
        if (!cancelled) setAvailable(body.available === true);
      } catch {
        if (!cancelled) setAvailable(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;

  const start = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/api/trial/no-card/line/start', {
        method: 'POST',
      });
      const body = (await response.json().catch(() => null)) as {
        url?: unknown;
      } | null;
      if (!response.ok || !isLineUrl(body?.url)) {
        throw new Error('start failed');
      }
      navigate(body.url);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-lg border border-dashed border-border p-4 text-center">
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          'checkout.no_card_trial_note',
          '{trialDays} days of PRO, no payment details. Available in Thailand only.'
        )}
      </p>
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={busy}
        onClick={() => void start()}
      >
        {t(
          'checkout.no_card_trial_cta',
          'No card? Start a free trial with LINE'
        )}
      </Button>
      {failed && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t(
            'billing.trial_error',
            'Something went wrong and no trial was started. Please try again.'
          )}
        </p>
      )}
    </div>
  );
}

const OUTCOMES = {
  started: [
    'billing.trial_started',
    'Your free trial has started. Enjoy PRO for {trialDays} days.',
  ],
  refused: [
    'billing.trial_refused',
    'We could not start a free trial for this account.',
  ],
  cancelled: [
    'billing.trial_cancelled',
    'LINE sign-in was cancelled. No trial was started.',
  ],
  error: [
    'billing.trial_error',
    'Something went wrong and no trial was started. Please try again.',
  ],
} as const;

export function TrialOutcomeNotice(): React.ReactElement | null {
  const { t } = useLocale();
  // Read from the address after mount: no Suspense boundary is needed and the
  // server render stays the same for every visitor.
  const [outcome, setOutcome] = useState<string | null>(null);
  useEffect(() => {
    setOutcome(new URLSearchParams(window.location.search).get('trial'));
  }, []);
  if (
    outcome === null ||
    !Object.prototype.hasOwnProperty.call(OUTCOMES, outcome)
  )
    return null;
  const [key, fallback] = OUTCOMES[outcome as keyof typeof OUTCOMES];
  return (
    <div
      role="status"
      className="mb-4 rounded-lg border border-border bg-muted/30 p-4 text-sm text-foreground"
    >
      {t(key, fallback)}
    </div>
  );
}

const CHAT_APP_NAMES: Record<string, string> = {
  LINE: 'LINE',
  TELEGRAM: 'Telegram',
  WHATSAPP: 'WhatsApp',
  ZALO: 'Zalo',
  MESSENGER: 'Messenger',
};

/** What a reseller's published listing shows (`trial.resellerContact`). */
export interface TrialResellerContact {
  displayName: string;
  channel: string | null;
  handle: string | null;
}

export function NoCardTrialBanner({
  endsAt,
  resellerContact,
  showActions = true,
}: {
  endsAt: string;
  /** Only for a free sample trial whose reseller has a published listing. */
  resellerContact?: TrialResellerContact;
  /** False in the admin's read-only view of another user. */
  showActions?: boolean;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  return (
    <div
      role="status"
      className="mb-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm text-foreground"
    >
      <p>
        {t(
          'billing.no_card_trial_active',
          'Your free trial ends on {date}. Choose a plan to keep PRO.'
        ).replace('{date}', formatDate(endsAt))}
      </p>
      {resellerContact && (
        <p className="mt-2" data-testid="trial-reseller-contact">
          {t(
            'billing.trial_reseller_contact',
            'Your free sample came from {name}. Ask them for a PRO pass.'
          ).replace('{name}', resellerContact.displayName)}
          {resellerContact.channel && resellerContact.handle && (
            <>
              {' '}
              <span className="font-semibold" dir="ltr">
                {CHAT_APP_NAMES[resellerContact.channel] ??
                  resellerContact.channel}
                : {resellerContact.handle}
              </span>
            </>
          )}
        </p>
      )}
      {showActions && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href="/redeem">
              {t('billing.redeem_pro_code', 'Redeem a PRO pass code')}
            </Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/pricing">{t('billing.see_plans', 'See plans')}</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
