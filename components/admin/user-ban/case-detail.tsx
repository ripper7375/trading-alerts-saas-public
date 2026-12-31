'use client';

/**
 * One ban case (design §11.3, order UB-3 sections 5.2 and 5.3). Every stored text is rendered as
 * text: no HTML, no links made from it.
 *
 * Opening an unseen case posts `seen` once; reading never changes anything by itself. After an
 * action the case is loaded again, and actions wait until it is.
 */

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { BanActor, BanCaseDetail } from '@/lib/admin/user-ban/types';
import { useLocale } from '@/lib/context/locale-context';
import { formatCurrencyAmount } from '@/lib/country-config';

import {
  NOTICE_TONES,
  noticeFor,
  postBan,
  type ActionNotice,
} from './action-client';
import { age } from './age';
import { CaseActions } from './case-actions';
import { BAN_CHANGED_EVENT } from './nav-badge';

/** The USD figures as they are owed, never converted. */
const usd = (amount: number): string =>
  formatCurrencyAmount(amount, { currency: 'USD', language: 'en-US' });

function who(actor: BanActor | null): string {
  if (!actor) return 'System';
  return actor.name ?? actor.email ?? actor.id;
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <Card className="border-border bg-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">{children}</CardContent>
    </Card>
  );
}

function Field({
  label,
  children,
  testId,
}: {
  label: string;
  children: React.ReactNode;
  testId?: string;
}): React.ReactElement {
  return (
    <div className="flex flex-wrap gap-x-2">
      <span className="text-muted-foreground">{label}:</span>
      <span className="break-all" data-testid={testId}>
        {children}
      </span>
    </div>
  );
}

function GateWarning({
  gate,
  disabled,
  onResync,
}: {
  gate: BanCaseDetail['gate'];
  disabled: boolean;
  onResync: () => void;
}): React.ReactElement | null {
  if (gate.state === 'match') return null;
  const expected = gate.shouldBeClosed ? 'refused' : 'allowed';
  return (
    <div
      role="alert"
      data-testid="gate-warning"
      className="space-y-2 rounded-lg border border-red-500/50 bg-red-500/10 p-3 text-sm"
    >
      <p>
        {gate.state === 'mismatch'
          ? `Redis and the database disagree. The database says this account is ${expected}; the live gate says otherwise. Re-sync writes the gate again from the database.`
          : `The live gate could not be checked (Redis did not answer). The database says this account is ${expected}.`}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={onResync}
      >
        Re-sync
      </Button>
    </div>
  );
}

const BILLING_NOTES: Record<string, string> = {
  SCHEDULE:
    'This subscription has a schedule, so it must be changed in the Stripe Dashboard.',
  CUSTOM_CANCEL:
    'This subscription has its own cancel date, so it must be changed in the Stripe Dashboard.',
  AUTOMATION_OFF:
    'Automatic billing changes are switched off: cancel the subscription in the Stripe Dashboard.',
  NO_STRIPE_KEY:
    'The service has no Stripe key. It retries every 5 minutes once one is set.',
  STRIPE_ERROR:
    'Stripe has not taken the change. The service retries every 5 minutes.',
};

/** What the ban system holds for this subscription (order UB-3e). */
function BillingState({
  billing,
}: {
  billing: BanCaseDetail['billing'];
}): React.ReactElement | null {
  if (!billing) return null;
  const note = billing.note ? BILLING_NOTES[billing.note] : undefined;
  return (
    <>
      {billing.paused && <p>Collection is paused by this case.</p>}
      {billing.status === 'scheduled' && (
        <p>Renewal is stopped. It is cancelled when the undo window ends.</p>
      )}
      {billing.status === 'pending' && !note && (
        <p>A change in Stripe is still to be made.</p>
      )}
      {note && (
        <p role="alert" className="text-amber-700 dark:text-amber-300">
          {note}
        </p>
      )}
    </>
  );
}

const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });

/** `Thai (th)`; the code alone when it names no language. */
function languageName(locale: string | null): string {
  if (!locale) return '—';
  try {
    const name = LANGUAGE_NAMES.of(locale);
    return name && name !== locale ? `${name} (${locale})` : locale;
  } catch {
    return locale;
  }
}

/** The person's own words: text only, never markup and never a link (design §11.6). */
function AppealText({
  testId,
  children,
}: {
  testId: string;
  children: string;
}): React.ReactElement {
  return (
    <p
      data-testid={testId}
      dir="auto"
      className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border p-3"
    >
      {children}
    </p>
  );
}

export function BanCaseDetailView({
  caseRef,
}: {
  caseRef: string;
}): React.ReactElement {
  const { formatDateTime } = useLocale();
  const [data, setData] = useState<BanCaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const marked = useRef<string | null>(null);
  /** Raised after an action: the case is loaded again, and `loaded` catches up when it is. */
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState(0);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [resyncing, setResyncing] = useState(false);

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      try {
        const response = await fetch(`/api/admin/user-ban/cases/${caseRef}`, {
          cache: 'no-store',
        });
        if (stale) return;
        if (!response.ok) {
          setError(
            response.status === 404
              ? 'No such case'
              : 'The case could not be loaded. Reload the page to try again.'
          );
          return;
        }
        const body = (await response.json()) as BanCaseDetail;
        if (stale) return;
        setData(body);
        setError(null);
        setLoaded(reload);
        if (body.case.seenAt || marked.current === caseRef) return;
        marked.current = caseRef;
        const seen = await fetch(`/api/admin/user-ban/cases/${caseRef}/seen`, {
          method: 'POST',
        });
        if (seen.ok) window.dispatchEvent(new Event(BAN_CHANGED_EVENT));
      } catch {
        if (!stale) {
          setError(
            'The case could not be loaded. Reload the page to try again.'
          );
        }
      }
    };
    void load();
    return () => {
      stale = true;
    };
  }, [caseRef, reload]);

  const settled = (next: ActionNotice): void => {
    setNotice(next);
    setReload((count) => count + 1);
    window.dispatchEvent(new Event(BAN_CHANGED_EVENT));
  };

  const resync = async (): Promise<void> => {
    setResyncing(true);
    const reply = await postBan(
      `/api/admin/user-ban/cases/${caseRef}/resync`,
      {}
    );
    setResyncing(false);
    if (!reply.ok) {
      settled({ tone: 'error', text: reply.message });
    } else if (reply.body.gate === 'failed') {
      settled({
        tone: 'warning',
        text: 'The live gate could not be updated. Try Re-sync again.',
      });
    } else {
      settled(noticeFor(reply.body, 'The live gate was updated.'));
    }
  };

  const back = (
    <Link href="/admin/user-ban" className="text-sm underline">
      ← All cases
    </Link>
  );

  if (!data) {
    return (
      <div className="space-y-4">
        {back}
        {error ? (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
      </div>
    );
  }

  const { case: banCase, user, subscription, affiliate, reseller } = data;
  const date = (value: string | null): string =>
    value ? formatDateTime(value) : '—';
  const stale = loaded !== reload;

  return (
    <div className="space-y-4">
      {back}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-bold">{banCase.ref}</h1>
        <Badge>{banCase.status}</Badge>
        <span className="text-sm text-muted-foreground">
          banned {date(banCase.bannedAt)} by {who(banCase.bannedBy)}
        </span>
      </div>

      <CaseActions detail={data} disabled={stale} onSettled={settled} />
      {notice && (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          data-testid="action-notice"
          className={`rounded-lg border p-3 text-sm ${NOTICE_TONES[notice.tone]}`}
        >
          {notice.text}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <GateWarning
        gate={data.gate}
        disabled={stale || resyncing}
        onResync={() => void resync()}
      />
      {data.deletionRequest && (
        <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
          Pending account deletion ({data.deletionRequest.status}), requested{' '}
          {date(data.deletionRequest.requestedAt)}.
        </div>
      )}

      {data.appeal && (
        <Section title="Appeal">
          <Field label="Status">
            {data.appeal.status === 'PENDING'
              ? 'Waiting for an answer'
              : `Answered by ${who(data.appeal.reviewedBy)}, ${date(data.appeal.reviewedAt)}`}
          </Field>
          <Field label="Sent">
            {`${date(data.appeal.submittedAt)} (${age(data.appeal.submittedAt)} ago)`}
          </Field>
          <Field label="Language">{languageName(data.appeal.locale)}</Field>
          <AppealText testId="appeal-message">{data.appeal.message}</AppealText>
          {data.appeal.addendum && (
            <>
              <p className="pt-2 text-muted-foreground">Added later:</p>
              <AppealText testId="appeal-addendum">
                {data.appeal.addendum}
              </AppealText>
            </>
          )}
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="User">
          {user ? (
            <>
              <Field label="E-mail">{user.email}</Field>
              <Field label="Name">{user.name ?? '—'}</Field>
              <Field label="Tier">{user.tier}</Field>
              <Field label="Account">
                {user.accountStatus}
                {user.isActive ? '' : ' (deactivated)'}
              </Field>
              <Field label="Created">{date(user.createdAt)}</Field>
              <Link href={`/admin/users/${user.id}`} className="underline">
                Open the user page
              </Link>
            </>
          ) : (
            <p>This account no longer exists.</p>
          )}
        </Section>

        <Section title="Why this ban">
          <p className="max-h-48 overflow-auto whitespace-pre-wrap break-words">
            {banCase.summary}
          </p>
          <Field label="Trigger">
            {banCase.trigger} ({banCase.mode})
          </Field>
          <Field label="Rules">{banCase.ruleIds.join(', ') || '—'}</Field>
          <Field label="Score">{banCase.score}</Field>
          {banCase.accountTakeoverHint && (
            <p className="text-amber-700 dark:text-amber-300">
              Possible account takeover: the user may be the victim.
            </p>
          )}
        </Section>

        <Section title="Subscription">
          {subscription ? (
            <>
              <Field label="Status">{subscription.status}</Field>
              <Field label="Provider">{subscription.provider ?? '—'}</Field>
              <Field label="Plan">{subscription.planType ?? '—'}</Field>
              <Field label="Renews or ends">
                {date(subscription.renewsAt)}
              </Field>
              {subscription.cancelAtPeriodEnd && (
                <p>Set to cancel at the end of the period.</p>
              )}
              {subscription.stripeSubscriptionId && (
                <Field label="Stripe subscription">
                  {subscription.stripeSubscriptionId}
                </Field>
              )}
              <p className="text-muted-foreground">
                A ban does not change billing by itself.
              </p>
              {subscription.stripeSubscriptionId &&
                (subscription.status === 'PAST_DUE' ||
                  subscription.status === 'UNPAID') && (
                  <p className="text-amber-700 dark:text-amber-300">
                    Stripe may still be retrying an unpaid invoice. Pausing does
                    not stop that: void the invoice in the Stripe Dashboard if
                    it should not be collected.
                  </p>
                )}
              <BillingState billing={data.billing} />
            </>
          ) : (
            <p>No subscription.</p>
          )}
        </Section>

        <Section title="Partner records">
          {!affiliate && !reseller && <p>Not an affiliate or reseller.</p>}
          {affiliate && (
            <>
              <Field label="Affiliate">{affiliate.status}</Field>
              <Field label="Pending commissions">
                {usd(affiliate.pendingUsd)}
              </Field>
              <Field label="Approved, not paid">
                {usd(affiliate.approvedUnpaidUsd)}
              </Field>
            </>
          )}
          {reseller && (
            <>
              <Field label="Reseller">
                {reseller.status} ({reseller.partnerHandle})
              </Field>
              <Link
                href={`/admin/resellers/${reseller.profileId}`}
                className="underline"
              >
                Open the reseller and its terminate-for-breach flow
              </Link>
              <p className="text-muted-foreground">
                A ban does not end the reseller contract.
              </p>
            </>
          )}
        </Section>

        <Section title="Case">
          <Field label="First opened by an admin">{date(banCase.seenAt)}</Field>
          {banCase.terminationRequestedBy && (
            <Field label="Termination requested">
              by {who(banCase.terminationRequestedBy)},{' '}
              {date(banCase.terminationRequestedAt)}
            </Field>
          )}
          {banCase.resolution && (
            <>
              <Field label="Resolution">
                {banCase.resolution} by {who(banCase.resolvedBy)},{' '}
                {date(banCase.resolvedAt)}
              </Field>
              <p className="whitespace-pre-wrap break-words">
                {banCase.resolutionNote}
              </p>
            </>
          )}
          {banCase.undoUntil && (
            <Field label="Undo possible until">{date(banCase.undoUntil)}</Field>
          )}
          {banCase.probationUntil && (
            <Field label="Probation until">
              {date(banCase.probationUntil)}
            </Field>
          )}
          <Field label="Version" testId="case-version">
            {banCase.version}
          </Field>
        </Section>

        <Section title="Evidence">
          {data.evidence.length === 0 ? (
            <p>No detection signals: detection is not running yet.</p>
          ) : (
            <ul className="max-h-64 space-y-1 overflow-auto">
              {data.evidence.map((signal) => (
                <li key={signal.id} className="break-words">
                  {date(signal.createdAt)} · {signal.ruleId} · {signal.severity}{' '}
                  · {signal.points} points · {signal.method ?? ''}{' '}
                  {signal.route ?? ''} {signal.status ?? ''}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <Section title="Other accounts on the same browsers">
        {data.linkedAccounts.length === 0 ? (
          <p>No other account was seen on them.</p>
        ) : (
          <ul className="max-h-64 space-y-1 overflow-auto">
            {data.linkedAccounts.map((account, index) => (
              <li
                key={`${account.maskedEmail}-${index}`}
                className="flex flex-wrap gap-x-2"
              >
                <span className="break-all">{account.maskedEmail}</span>
                <span>
                  {account.tier} · {account.accountStatus}
                </span>
                <span className="text-muted-foreground">
                  {account.sharedBrowsers === 1
                    ? '1 browser'
                    : `${account.sharedBrowsers} browsers`}
                  , last seen {date(account.lastSeenAt)}
                </span>
                {account.caseRef && (
                  <Link
                    href={`/admin/user-ban/${account.caseRef}`}
                    className="font-mono underline"
                  >
                    {account.caseRef}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground">
          Browsers are recorded only while identity capture is on (Settings
          tab).
        </p>
      </Section>

      <Section title="Audit trail">
        {data.audit.length === 0 ? (
          <p>No entries.</p>
        ) : (
          <ul className="space-y-3">
            {data.audit.map((entry) => (
              <li key={entry.id} className="border-b border-border pb-2">
                <p className="font-medium">
                  {entry.action}{' '}
                  <span className="font-normal text-muted-foreground">
                    {date(entry.createdAt)} ·{' '}
                    {entry.actorType === 'ADMIN'
                      ? who(entry.actor)
                      : entry.actorType}
                  </span>
                </p>
                {entry.detail.map((line) => (
                  <p key={line} className="whitespace-pre-wrap break-words">
                    {line}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
