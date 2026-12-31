'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';

import {
  TURNSTILE_FAILED_CODE,
  useTurnstile,
} from '@/components/auth/turnstile-widget';
import { ProblemCases } from '@/components/reseller/problem-case-card';
import {
  ClaimNotice,
  CodeWarning,
  type WarningKind,
} from '@/components/reseller/redeem-notices';
import {
  ReviewInvite,
  type ReviewInviteData,
} from '@/components/reseller/review-invite';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import type { ClaimStatusDto } from '@/lib/reseller/claims';
import type { SellerCard } from '@/lib/reseller/directory';
import {
  PENDING_CODE_STORAGE_KEY,
  PENDING_CODE_TTL_MS,
  clearPendingRedemption,
  noteRedemptionStarted,
  readPendingRedemption,
  savePendingCode,
} from '@/lib/reseller/pending-code';
import { SAMPLE_CONSENT_VERSION } from '@/lib/sample-code/consent';
import { deviceTraitsDigest } from '@/lib/sample-code/device-traits-client';

export { PENDING_CODE_STORAGE_KEY, PENDING_CODE_TTL_MS };

/** Answers that say the code itself will never work: stop keeping it. */
const DEAD_CODE_ANSWERS: readonly string[] = [
  'CODE_INVALID',
  'CODE_UNAVAILABLE',
  'CODE_ALREADY_REDEEMED',
  'CODE_CLAIMED_BY_ANOTHER',
];

/** Answers about the code itself that get a warning when the seller comes with them. */
const WARNINGS: Record<string, WarningKind> = {
  CODE_INVALID: 'NOT_FOUND',
  CODE_UNAVAILABLE: 'CANCELLED',
  CODE_ALREADY_REDEEMED: 'USED',
  CODE_CLAIMED_BY_ANOTHER: 'USED',
};

interface Success {
  days: number;
  expiresAt: string;
  /** A free sample code, not a paid pass. */
  sample: boolean;
  /** Days still left on a trial or pass that the new days were added after. */
  carriedDays: number;
  review?: ReviewInviteData;
}

interface Failure {
  code: string;
  earliestRedeemAt?: string;
  /** What was submitted, shown back in a warning. */
  typed?: string;
  /** Present (maybe null) when the answer is about a reseller code. */
  seller?: SellerCard | null;
  /** This account used the code itself: a notice, not a warning. */
  mine?: boolean;
  review?: ReviewInviteData;
}

/** Uppercase, no spaces: what the box shows while the visitor types or pastes. */
export function formatTypedCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase().slice(0, 40);
}

// Zero-width characters and the bidi marks a right-to-left chat app adds.
const INVISIBLE = /[\u00AD\u200B-\u200F\u2060\u2066-\u2069\uFEFF\s]/g;
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;

/**
 * Whether what is typed reads as a free sample code. Only for the notice on this
 * page: the server decides which flow a code goes to (`canonicalizeTypedCode`,
 * which is not imported here because its module needs Node's `crypto`).
 */
export function looksLikeSampleCode(code: string): boolean {
  return code
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(DASHES, '-')
    .toUpperCase()
    .startsWith('FREE-');
}

/**
 * The page for reseller pass codes (`DAVIN-`) and free sample codes (`FREE-`).
 * `signedIn` and `collectDeviceTraits` are decided on the server; with the
 * latter, a sample code is sent with a digest of the device's characteristics
 * (`device-traits-client.ts`). A sample code is sent, and anything about the
 * device computed, only after the person ticks the consent box
 * (`lib/sample-code/consent.ts`). The code from a `?code=` link is taken
 * from the address in the browser only, kept in localStorage for up to 24 hours
 * and removed from the address bar at once, so it never reaches the
 * server-rendered HTML, a log, a referrer or `callbackUrl`.
 */
export function RedeemView({
  signedIn,
  collectDeviceTraits = false,
}: {
  signedIn: boolean;
  collectDeviceTraits?: boolean;
}): React.ReactElement {
  const { t, formatDate, formatDateTime } = useLocale();
  const { update } = useSession();
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<'idle' | 'working' | 'done'>('idle');
  const [success, setSuccess] = useState<Success | null>(null);
  /** Changes whenever this page may have opened or closed a problem case. */
  const [caseVersion, setCaseVersion] = useState(0);
  const refreshCases = useCallback(() => setCaseVersion((v) => v + 1), []);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** A code just registered; `claim` null when its details could not be read. */
  const [registered, setRegistered] = useState<{
    claim: ClaimStatusDto | null;
    review?: ReviewInviteData;
  } | null>(null);
  /** The code that was waiting when the page opened, '' when there was none. */
  const [waiting, setWaiting] = useState('');
  /** The consent box of a free sample. */
  const [agreed, setAgreed] = useState(false);
  const started = useRef(false);
  const turnstile = useTurnstile();
  const {
    required: turnstileOn,
    token: turnstileToken,
    reset: resetTurnstile,
  } = turnstile;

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
      savePendingCode(formatTypedCode(fromLink));
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname
      );
    }
    const entry = readPendingRedemption();
    const pending = formatTypedCode(entry?.code ?? '');
    setWaiting(pending);
    if (!signedIn) return;
    setCode(pending);
    // They are back and no code is waiting: nothing left to remind them of.
    if (entry && pending === '') clearPendingRedemption();
  }, [signedIn]);

  const submit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (phase === 'working' || code === '') return;
      const sample = looksLikeSampleCode(code);
      if (sample && !agreed) return;
      setPhase('working');
      setFailure(null);
      setRegistered(null);
      const check = turnstileOn && sample;
      try {
        const deviceTraits =
          collectDeviceTraits && sample ? await deviceTraitsDigest() : null;
        const res = await fetch('/api/reseller/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            ...(sample && { consentVersion: SAMPLE_CONSENT_VERSION }),
            ...(check && { turnstileToken }),
            ...(deviceTraits && { deviceTraits }),
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          code?: string;
          expiresAt?: string;
          durationDays?: number;
          earliestRedeemAt?: string;
          carriedDays?: number;
          kind?: string;
          state?: string;
          claim?: ClaimStatusDto | null;
          seller?: SellerCard | null;
          mine?: boolean;
          review?: ReviewInviteData;
        };
        if (res.ok && body.ok && body.state === 'WAITING') {
          clearPendingRedemption();
          setWaiting('');
          setCode('');
          setRegistered({ claim: body.claim ?? null, review: body.review });
          refreshCases();
          setPhase('idle');
          return;
        }
        if (res.ok && body.ok && body.expiresAt) {
          clearPendingRedemption();
          setWaiting('');
          setCode('');
          setSuccess({
            days: body.durationDays ?? 0,
            expiresAt: body.expiresAt,
            sample: body.kind === 'FREE_SAMPLE',
            carriedDays: body.carriedDays ?? 0,
            review: body.review,
          });
          setPhase('done');
          // A redemption may have closed a case, or left another code to appeal for.
          refreshCases();
          // The tier lives in the session token: refresh it so the next page
          // already sees PRO (app/upgrade/success precedent).
          try {
            await update();
          } catch {
            // The next sign-in or refresh shows PRO.
          }
          return;
        }
        if (body.code && DEAD_CODE_ANSWERS.includes(body.code)) {
          clearPendingRedemption();
          setWaiting('');
        }
        setFailure({
          code: body.code ?? 'REDEEM_FAILED',
          earliestRedeemAt: body.earliestRedeemAt,
          typed: code,
          ...(body.seller !== undefined && { seller: body.seller }),
          mine: body.mine,
          review: body.review,
        });
      } catch {
        setFailure({ code: 'REDEEM_FAILED' });
      } finally {
        // A token works once: every attempt starts a fresh challenge.
        if (check) resetTurnstile();
      }
      setPhase('idle');
    },
    [
      code,
      phase,
      update,
      refreshCases,
      turnstileOn,
      turnstileToken,
      resetTurnstile,
      collectDeviceTraits,
      agreed,
    ]
  );

  const errorText = (f: Failure): string => {
    if (f.mine) {
      return t(
        'redeem.warning.mine',
        'You already used this code on this account.'
      );
    }
    switch (f.code) {
      case 'CODE_CLAIMED_BY_ANOTHER':
        return t(
          'redeem.warning.used_body',
          'Another account used this code. Your seller may have sold it twice. Do not pay again. If that was your own other account, sign in with it.'
        );
      case 'TOO_MANY_WAITING':
        return t(
          'redeem.waiting.too_many',
          'You already have the maximum number of codes waiting.'
        );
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
      case 'SAMPLE_PROGRAM_DISABLED':
        return t(
          'redeem.error.sample_disabled',
          'Free samples cannot be redeemed right now. Please try again later.'
        );
      case 'CONSENT_REQUIRED':
        return t(
          'redeem.error.consent_required',
          'Reload this page, tick the box to agree, then try again. The code was not used up.'
        );
      case 'ALREADY_PRO':
        return t(
          'redeem.error.already_pro',
          'Your account already has PRO, so a free sample cannot be added. The code was not used up.'
        );
      case 'FREE_TRIAL_ALREADY_USED':
        return t(
          'redeem.error.trial_used',
          'You have already used your free PRO trial. The code was not used up. Ask your reseller for a PRO pass or choose a plan.'
        );
      case 'ACCOUNT_NOT_ELIGIBLE':
        return t(
          'redeem.error.not_eligible',
          'Free samples are for new accounts. The code was not used up.'
        );
      case 'SAMPLE_LIMIT_REACHED':
        return t(
          'redeem.error.sample_limit',
          'This sample cannot be redeemed right now. Contact your reseller.'
        );
      case TURNSTILE_FAILED_CODE:
        return t(
          'auth.turnstile.failed',
          'Security check failed. Please try again.'
        );
      default:
        return t(
          'redeem.error.generic',
          'Something went wrong. Please try again.'
        );
    }
  };

  const warning =
    failure && !failure.mine && failure.seller !== undefined
      ? WARNINGS[failure.code]
      : undefined;
  const isSample = looksLikeSampleCode(signedIn ? code : waiting);
  // A free sample also asks for the bot check. The widget mounts only once a
  // sample code is in the box, after the code has left the address bar.
  const needsCheck = isSample && turnstile.required;
  const [consentBefore, consentAfter = ''] = t(
    'redeem.sample.consent',
    'I agree that DavinTrade collects information about my device and network to limit the free sample to one per person, as described in the {policy}.'
  ).split('{policy}');
  const sampleNotice = (
    <p
      className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-foreground"
      data-testid="redeem-sample-notice"
    >
      {t(
        'redeem.sample.notice',
        'Free PRO sample. No card needed. Do not pay anyone for this code.'
      )}
    </p>
  );

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col justify-center gap-6 px-4 py-12">
      <header className="space-y-2 text-center">
        <h1 className="text-3xl font-bold text-foreground">
          {t('redeem.title', 'Activate your PRO code')}
        </h1>
        <p className="text-muted-foreground">
          {t('redeem.subtitle', 'Enter your code to unlock PRO.')}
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
              'Sign in or create a free account to activate your code.'
            )}
          </p>
          {isSample && sampleNotice}
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild>
              <Link
                href="/login?callbackUrl=%2Fredeem"
                onClick={noteRedemptionStarted}
              >
                {t('Sign In')}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link
                href="/register?callbackUrl=%2Fredeem"
                onClick={noteRedemptionStarted}
              >
                {t('Create Account')}
              </Link>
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
            {success.sample
              ? t(
                  'redeem.sample.success_body',
                  'Your free PRO sample is active until {date}.'
                ).replace('{date}', formatDate(success.expiresAt))
              : t(
                  'redeem.success_body',
                  '{days} days of PRO were added. Your pass is active until {date}.'
                )
                  .replace('{days}', String(success.days))
                  .replace('{date}', formatDate(success.expiresAt))}
          </p>
          {success.carriedDays > 0 && (
            <p className="text-foreground" data-testid="redeem-carried-days">
              {t(
                'redeem.carried_days',
                'Days you still had: {days}. They were kept, and PRO now ends on {date}.'
              )
                .replace('{days}', String(success.carriedDays))
                .replace('{date}', formatDateTime(success.expiresAt))}
            </p>
          )}
          <Button asChild>
            <Link href="/dashboard">{t('Go to Dashboard')}</Link>
          </Button>
          {success.review ? <ReviewInvite review={success.review} /> : null}
        </div>
      ) : (
        <form
          onSubmit={(event) => void submit(event)}
          className="space-y-4 rounded-lg border border-border bg-card p-6"
          data-testid="redeem-form"
        >
          {waiting !== '' && code === waiting && (
            <p
              className="text-sm font-medium text-foreground"
              data-testid="redeem-pending"
            >
              {t(
                'redeem.pending_prompt',
                'Your code is waiting. Finish activating it below.'
              )}
            </p>
          )}
          {isSample && sampleNotice}
          <label className="block space-y-2">
            <span className="text-sm font-medium text-foreground">
              {t('redeem.code_label', 'Code')}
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
              placeholder="XXXX-XXX-XXXXXXXXXX"
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-base tracking-wide text-foreground"
            />
          </label>
          {failure && !warning && (
            <p
              role="alert"
              className="text-sm text-red-600"
              data-testid="redeem-error"
            >
              {errorText(failure)}
            </p>
          )}
          {needsCheck && turnstile.widget}
          {isSample && (
            <div className="flex items-start gap-2.5">
              <input
                id="redeem-consent"
                type="checkbox"
                required
                checked={agreed}
                onChange={(event) => setAgreed(event.target.checked)}
                className="mt-1 h-4 w-4 shrink-0 accent-primary"
              />
              <label
                htmlFor="redeem-consent"
                className="cursor-pointer text-sm text-foreground"
              >
                {consentBefore}
                {/* a new tab, so the typed code is still here afterwards */}
                <Link
                  href="/privacy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  {t('Privacy Policy')}
                </Link>
                {consentAfter}
              </label>
            </div>
          )}
          <Button
            type="submit"
            className="w-full"
            disabled={
              phase === 'working' ||
              code === '' ||
              (isSample && !agreed) ||
              (needsCheck && !turnstile.ready)
            }
          >
            {phase === 'working'
              ? t('redeem.submitting', 'Activating...')
              : t('redeem.submit', 'Activate PRO')}
          </Button>
          {!isSample && (
            <p className="text-xs text-muted-foreground">
              {t(
                'redeem.help',
                'Each code can be used once. If you already have a pass, the new days are added after it ends.'
              )}
            </p>
          )}
        </form>
      )}
      {failure && warning ? (
        <CodeWarning
          kind={warning}
          typedCode={failure.typed}
          seller={failure.seller ?? null}
          target={{ rawCode: failure.typed ?? '' }}
          onReported={refreshCases}
        />
      ) : null}
      {failure?.review ? <ReviewInvite review={failure.review} /> : null}
      {registered ? (
        <ClaimNotice claim={registered.claim} onReported={refreshCases} />
      ) : null}
      {registered?.review ? <ReviewInvite review={registered.review} /> : null}
      {signedIn ? <ProblemCases refreshKey={caseVersion} /> : null}
    </main>
  );
}
