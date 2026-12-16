'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

/** Where a code from `?code=` waits while the visitor signs in. */
export const PENDING_CODE_STORAGE_KEY = 'davintrade.reseller.pendingCode';

interface Success {
  days: number;
  expiresAt: string;
}

interface Failure {
  code: string;
  earliestRedeemAt?: string;
}

/** Uppercase, no spaces: what the box shows while the visitor types or pastes. */
export function formatTypedCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase().slice(0, 40);
}

function readPendingCode(): string {
  try {
    return window.sessionStorage.getItem(PENDING_CODE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function writePendingCode(value: string | null): void {
  try {
    if (value) window.sessionStorage.setItem(PENDING_CODE_STORAGE_KEY, value);
    else window.sessionStorage.removeItem(PENDING_CODE_STORAGE_KEY);
  } catch {
    // Storage can be blocked: the visitor types the code again.
  }
}

/**
 * The reseller pass page. `signedIn` is decided on the server; the code from a
 * `?code=` link is taken from the address in the browser only, kept in
 * sessionStorage and removed from the address bar at once, so it never reaches
 * the server-rendered HTML, a log, a referrer or `callbackUrl`.
 */
export function RedeemView({
  signedIn,
}: {
  signedIn: boolean;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const { update } = useSession();
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<'idle' | 'working' | 'done'>('idle');
  const [success, setSuccess] = useState<Success | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const started = useRef(false);

  // Take a code off the address and out of sight, then restore a waiting one.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // The server moves a `?code=` into the fragment (next.config.js redirect), so
    // the code never reaches the rendered page; `?code=` is still read as a
    // fallback (a request that skipped the redirect).
    const fromHash = new URLSearchParams(
      window.location.hash.replace(/^#/, '')
    ).get('code');
    const fromLink =
      fromHash ?? new URLSearchParams(window.location.search).get('code');
    if (fromLink) {
      writePendingCode(formatTypedCode(fromLink));
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname
      );
    }
    if (signedIn) setCode(readPendingCode());
  }, [signedIn]);

  const submit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (phase === 'working' || code === '') return;
      setPhase('working');
      setFailure(null);
      try {
        const res = await fetch('/api/reseller/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          code?: string;
          expiresAt?: string;
          durationDays?: number;
          earliestRedeemAt?: string;
        };
        if (res.ok && body.ok && body.expiresAt) {
          writePendingCode(null);
          setCode('');
          setSuccess({
            days: body.durationDays ?? 0,
            expiresAt: body.expiresAt,
          });
          setPhase('done');
          // The tier lives in the session token: refresh it so the next page
          // already sees PRO (app/upgrade/success precedent).
          try {
            await update();
          } catch {
            // The next sign-in or refresh shows PRO.
          }
          return;
        }
        setFailure({
          code: body.code ?? 'REDEEM_FAILED',
          earliestRedeemAt: body.earliestRedeemAt,
        });
      } catch {
        setFailure({ code: 'REDEEM_FAILED' });
      }
      setPhase('idle');
    },
    [code, phase, update]
  );

  const errorText = (f: Failure): string => {
    switch (f.code) {
      case 'CODE_INVALID':
      case 'CODE_UNAVAILABLE':
        return t(
          'redeem.error.invalid',
          'This code is not valid or is no longer available.'
        );
      case 'CODE_NOT_ACTIVATED':
        return t(
          'redeem.error.not_activated',
          'This code has not been activated yet. Please contact your reseller.'
        );
      case 'CODE_ALREADY_REDEEMED':
        return t(
          'redeem.error.already_redeemed',
          'This code has already been used.'
        );
      case 'SELF_REDEMPTION_FORBIDDEN':
        return t(
          'redeem.error.self',
          'You cannot redeem a code issued to your own partner account.'
        );
      case 'LIVE_CARD_SUBSCRIPTION':
        return t(
          'redeem.error.live_card',
          'You have a card subscription. You can redeem a pass code once it has ended.'
        );
      case 'COMP_ACCOUNT_BLOCKED':
        return t(
          'redeem.error.comp',
          'Your partner account already includes PRO, so a pass code cannot be redeemed on it.'
        );
      case 'OTHER_PREPAID_PLAN_ACTIVE':
        return t(
          'redeem.error.other_prepaid',
          'You already have an active prepaid plan. You can redeem a pass code once it has ended.'
        );
      case 'MAX_STACK_EXCEEDED':
        return t(
          'redeem.error.max_stack',
          'You can hold at most 365 days of PRO. You can redeem this code again from {date}.'
        ).replace(
          '{date}',
          f.earliestRedeemAt ? formatDate(f.earliestRedeemAt) : ''
        );
      case 'RATE_LIMITED':
      case 'RATE_LIMIT_UNAVAILABLE':
        return t(
          'redeem.error.rate_limited',
          'Too many unsuccessful attempts. Please try again later.'
        );
      case 'RESELLER_PROGRAM_DISABLED':
        return t(
          'redeem.error.disabled',
          'Pass codes cannot be redeemed right now. Please try again later.'
        );
      default:
        return t(
          'redeem.error.generic',
          'Something went wrong. Please try again.'
        );
    }
  };

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col justify-center gap-6 px-4 py-12">
      <header className="space-y-2 text-center">
        <h1 className="text-3xl font-bold text-foreground">
          {t('redeem.title', 'Activate your PRO pass')}
        </h1>
        <p className="text-muted-foreground">
          {t(
            'redeem.subtitle',
            'Enter the code you received from your DavinTrade reseller to unlock PRO.'
          )}
        </p>
      </header>

      {!signedIn ? (
        <div
          className="space-y-4 rounded-lg border border-border bg-card p-6 text-center"
          data-testid="redeem-signed-out"
        >
          <p className="text-foreground">
            {t(
              'redeem.signin_prompt',
              'Sign in or create a free account to activate your PRO pass.'
            )}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild>
              <Link href="/login?callbackUrl=%2Fredeem">{t('Sign In')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/register">{t('Create Account')}</Link>
            </Button>
          </div>
        </div>
      ) : phase === 'done' && success ? (
        <div
          role="status"
          className="space-y-4 rounded-lg border border-border bg-card p-6 text-center"
          data-testid="redeem-success"
        >
          <h2 className="text-xl font-semibold text-foreground">
            {t('redeem.success_title', 'PRO is active')}
          </h2>
          <p className="text-foreground">
            {t(
              'redeem.success_body',
              '{days} days of PRO were added. Your pass is active until {date}.'
            )
              .replace('{days}', String(success.days))
              .replace('{date}', formatDate(success.expiresAt))}
          </p>
          <Button asChild>
            <Link href="/dashboard">{t('Go to Dashboard')}</Link>
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(event) => void submit(event)}
          className="space-y-4 rounded-lg border border-border bg-card p-6"
          data-testid="redeem-form"
        >
          <label className="block space-y-2">
            <span className="text-sm font-medium text-foreground">
              {t('redeem.code_label', 'Pass code')}
            </span>
            <input
              type="text"
              name="pass-code"
              value={code}
              onChange={(event) => setCode(formatTypedCode(event.target.value))}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              dir="ltr"
              placeholder="DAVIN-XXX-XXXXXXXXXX"
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-base tracking-wide text-foreground"
            />
          </label>
          {failure && (
            <p
              role="alert"
              className="text-sm text-red-600"
              data-testid="redeem-error"
            >
              {errorText(failure)}
            </p>
          )}
          <Button
            type="submit"
            className="w-full"
            disabled={phase === 'working' || code === ''}
          >
            {phase === 'working'
              ? t('redeem.submitting', 'Activating...')
              : t('redeem.submit', 'Activate PRO')}
          </Button>
          <p className="text-xs text-muted-foreground">
            {t(
              'redeem.help',
              'Each code can be used once. If you already have a pass, the new days are added after it ends.'
            )}
          </p>
        </form>
      )}
    </main>
  );
}
