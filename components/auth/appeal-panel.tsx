'use client';

/**
 * The words and the appeal on /account-suspended (order UB-4 §5.3).
 *
 * The page is public and holds nothing about anybody. What is shown about a case comes from
 * `/api/account/ban/status`, which answers only a browser that proved the account moments ago.
 * Without that proof the person is sent to sign in again; while appeals cannot be taken, to the
 * support address.
 */

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  ACCOUNT_APPEAL_HREF,
  ACCOUNT_APPEAL_MAIL_HREF,
  APPEAL_MAX_LENGTH,
  APPEAL_MIN_LENGTH,
  APPEAL_SEND_PATH,
  APPEAL_STATUS_PATH,
  type AppealStatus,
} from '@/lib/auth/account-suspended';
import { useLocale } from '@/lib/context/locale-context';

import { TURNSTILE_FAILED_CODE, useTurnstile } from './turnstile-widget';

type View =
  | { kind: 'loading' }
  /** This browser holds no ticket. */
  | { kind: 'no_ticket' }
  /** Appeals cannot be taken now. */
  | { kind: 'off' }
  | { kind: 'case'; appeal: AppealStatus };

const STATES: ReadonlyArray<AppealStatus['state']> = [
  'none',
  'under_review',
  'kept',
  'restored',
  'closed',
];

function isAppealStatus(value: unknown): value is AppealStatus {
  const status = value as AppealStatus | null;
  return (
    typeof status?.ref === 'string' &&
    typeof status.bannedAt === 'string' &&
    STATES.includes(status.state)
  );
}

async function readStatus(): Promise<View> {
  try {
    const response = await fetch(APPEAL_STATUS_PATH, { cache: 'no-store' });
    if (!response.ok) return { kind: 'off' };
    const body = await response.json();
    if (body?.appeal === null) return { kind: 'no_ticket' };
    return isAppealStatus(body?.appeal)
      ? { kind: 'case', appeal: body.appeal }
      : { kind: 'off' };
  } catch {
    return { kind: 'off' };
  }
}

export function AppealPanel(): React.JSX.Element {
  const { t, formatDate, language } = useLocale();
  const turnstile = useTurnstile();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [website, setWebsite] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noteAdded, setNoteAdded] = useState(false);

  useEffect(() => {
    let gone = false;
    void readStatus().then((next) => {
      if (!gone) setView(next);
    });
    return () => {
      gone = true;
    };
  }, []);

  const appeal = view.kind === 'case' ? view.appeal : null;
  const state = appeal?.state;

  async function send(
    event: FormEvent,
    kind: 'appeal' | 'addendum'
  ): Promise<void> {
    event.preventDefault();
    if (!appeal) return;
    setError(null);
    setNoteAdded(false);
    if (message.trim().length < APPEAL_MIN_LENGTH) {
      setError('MESSAGE_INVALID');
      return;
    }
    if (appeal.codeRequired && !/^\d{6}$/.test(code)) {
      setError('CODE_REQUIRED');
      return;
    }

    setSending(true);
    try {
      const response = await fetch(APPEAL_SEND_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          message,
          ...(appeal.codeRequired ? { code } : {}),
          ...(kind === 'appeal' ? { locale: language } : {}),
          ...(turnstile.token ? { turnstileToken: turnstile.token } : {}),
          website,
        }),
      });
      const body = await response.json().catch(() => null);
      if (response.ok && isAppealStatus(body?.appeal)) {
        setView({ kind: 'case', appeal: body.appeal });
        setMessage('');
        setNoteAdded(kind === 'addendum');
        return;
      }
      const reason = typeof body?.error === 'string' ? body.error : 'FAILED';
      // What this page showed is out of date: show what is true now.
      if (reason === 'APPEAL_ALREADY_FILED' || reason === 'APPEAL_INVALID') {
        const next = await readStatus();
        setView(next);
        // When the case itself moved on, the new screen says it.
        if (
          next.kind === 'case' &&
          (next.appeal.state !== appeal.state ||
            next.appeal.addendumAllowed !== appeal.addendumAllowed)
        ) {
          return;
        }
      }
      setError(reason);
    } catch {
      setError('FAILED');
    } finally {
      setSending(false);
      // A code and a Turnstile token each work once.
      setCode('');
      if (turnstile.required) turnstile.reset();
    }
  }

  function errorText(reason: string): string {
    switch (reason) {
      case 'CODE_REQUIRED':
        return t(
          'auth.appeal.error.code_required',
          'Enter the 6-digit code from your authenticator app.'
        );
      case 'CODE_INVALID':
        return t(
          'auth.appeal.error.code_invalid',
          'That code did not work. Wait for a new code and try again.'
        );
      case 'MESSAGE_INVALID':
        return t(
          'auth.appeal.error.length',
          'Write between 20 and 2,000 characters.'
        );
      case 'APPEAL_RATE_LIMITED':
        return t(
          'auth.appeal.error.rate_limited',
          'Too many attempts. Please try again later.'
        );
      case 'APPEAL_UNAVAILABLE':
        return t(
          'auth.appeal.error.unavailable',
          'Appeals are not available right now. Please write to support@davintrade.app.'
        );
      case 'APPEAL_INVALID':
        return t(
          'auth.appeal.error.expired',
          'This page has timed out. Please sign in again.'
        );
      case TURNSTILE_FAILED_CODE:
        return t(
          'auth.turnstile.failed',
          'Security check failed. Please try again.'
        );
      default:
        return t(
          'auth.appeal.error.failed',
          'Your message could not be sent. Please try again or write to support@davintrade.app.'
        );
    }
  }

  function title(): string {
    if (state === 'restored') {
      return t('auth.appeal.restored_title', 'Access restored');
    }
    if (state === 'closed') {
      return t('auth.appeal.closed_title', 'Account closed');
    }
    return t('auth.suspended.title', 'Account Suspended');
  }

  function outcome(): string | null {
    switch (state) {
      case 'under_review':
        return t(
          'auth.appeal.under_review',
          'Your appeal is under review. We will write to you by e-mail.'
        );
      case 'kept':
        return t(
          'auth.appeal.kept',
          'We reviewed your appeal. The suspension stays. Questions: support@davintrade.app'
        );
      case 'restored':
        return t(
          'auth.appeal.restored',
          'Your access has been restored. Please sign in again.'
        );
      case 'closed':
        return t(
          'auth.appeal.closed',
          'This account has been permanently closed. If you believe this is a mistake, write to support@davintrade.app.'
        );
      default:
        return null;
    }
  }

  function form(kind: 'appeal' | 'addendum'): React.JSX.Element {
    return (
      <form
        noValidate
        onSubmit={(event) => void send(event, kind)}
        className="space-y-3 text-start"
      >
        {kind === 'appeal' && (
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {t(
              'auth.appeal.intro',
              'Tell us why this should be reviewed. You can send one appeal, and add one note within 24 hours. (20 to 2,000 characters)'
            )}
          </p>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="appeal-message">
            {kind === 'appeal'
              ? t('auth.appeal.message_label', 'Your appeal')
              : t(
                  'auth.appeal.note_label',
                  'Add a note (once, within 24 hours)'
                )}
          </Label>
          <Textarea
            id="appeal-message"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            maxLength={APPEAL_MAX_LENGTH}
            rows={5}
            required
          />
          <p dir="ltr" className="text-end text-[11px] text-slate-500">
            {message.length} / {APPEAL_MAX_LENGTH}
          </p>
        </div>

        {appeal?.codeRequired && (
          <div className="space-y-1.5">
            <Label htmlFor="appeal-code">
              {t('auth.appeal.code_label', 'Authenticator code (6 digits)')}
            </Label>
            <Input
              id="appeal-code"
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, ''))
              }
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t(
                'auth.appeal.code_hint',
                'Each code works once. If you have just used one, wait for the next.'
              )}
            </p>
          </div>
        )}

        {/* The canary field: a person never sees it (design §10.2). */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-0 w-0 overflow-hidden opacity-0"
        >
          <input
            type="text"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
          />
        </div>

        {turnstile.widget}

        <Button
          type="submit"
          className="w-full"
          size="lg"
          disabled={sending || !turnstile.ready}
        >
          {sending
            ? t('Sending...')
            : kind === 'appeal'
              ? t('auth.appeal.send', 'Send appeal')
              : t('auth.appeal.send_note', 'Send note')}
        </Button>
      </form>
    );
  }

  const suspended = state !== 'restored' && state !== 'closed';
  const answer = outcome();

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          {title()}
        </h1>
        {!appeal && (
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {t(
              'auth.suspended.body',
              'Your account has been suspended. Please contact the administrator.'
            )}
          </p>
        )}
        {appeal && suspended && (
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {t(
              'auth.suspended.reason',
              'We suspended this account because of activity that may break our terms or put the service at risk.'
            )}
          </p>
        )}
      </div>

      {appeal && (
        <dl className="flex justify-center gap-6 text-xs">
          <div>
            <dt className="text-slate-500 dark:text-slate-400">
              {t('auth.suspended.reference', 'Reference')}
            </dt>
            <dd dir="ltr" className="font-mono font-semibold">
              {appeal.ref}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500 dark:text-slate-400">
              {t('auth.suspended.since', 'Suspended on')}
            </dt>
            <dd className="font-semibold">{formatDate(appeal.bannedAt)}</dd>
          </div>
        </dl>
      )}

      {answer && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 dark:border-slate-800 dark:bg-[#06080e] dark:text-slate-200">
          {answer}
        </p>
      )}

      {noteAdded && (
        <p role="status" className="text-xs text-emerald-600">
          {t('auth.appeal.note_added', 'Your note has been added.')}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {errorText(error)}
        </p>
      )}

      {state === 'none' && appeal?.appealAllowed && form('appeal')}
      {state === 'under_review' && appeal?.addendumAllowed && form('addendum')}

      {view.kind === 'no_ticket' && (
        <Button asChild className="w-full" size="lg">
          <Link href={ACCOUNT_APPEAL_HREF}>
            {t('auth.suspended.appeal', 'Appeal this decision')}
          </Link>
        </Button>
      )}
      {view.kind === 'off' && (
        <Button asChild className="w-full" size="lg">
          <a href={ACCOUNT_APPEAL_MAIL_HREF}>
            {t('auth.suspended.appeal', 'Appeal this decision')}
          </a>
        </Button>
      )}
    </div>
  );
}
