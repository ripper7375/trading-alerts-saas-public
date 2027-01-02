'use client';

/**
 * The agent's open tickets and the four answers to a payment proof (Remittance Agent M4c). The
 * proof opens in a new tab from a 60-second link. A high-risk proof cannot be confirmed here;
 * the server refuses it too.
 */

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import { formatPayableAmount } from '@/lib/i18n/format-local-amount';

import { callAgent } from './api';
import { agentError } from './errors';

export interface Ticket {
  reference: string;
  status: string;
  reserveState: string;
  currency: string;
  localAmount: string;
  uniqueCode: number | null;
  paymentExpiresAt: string;
  slaDeadlineAt: string | null;
  pendingClearingUntil: string | null;
  account: {
    bankOrWalletName: string;
    displayLabelMasked: string;
  };
  proof: {
    referenceId: string;
    declaredPaidAt: string;
    isLateProof: boolean;
    isDuplicate: boolean;
    riskTier: string | null;
    editorSoftware: boolean;
    paidBeforeOrder: boolean;
    hasFile: boolean;
  } | null;
}

const DECIDABLE = ['UNDER_REVIEW', 'PENDING_CLEARING'];
const CLEARING_HOURS = [24, 48];
const inputClass = 'rounded-md border bg-background px-2 py-1 text-sm';

function TicketCard({
  ticket,
  onChanged,
}: {
  ticket: Ticket;
  onChanged: (message: string) => void;
}): React.ReactElement {
  const { t, language, formatDateTime } = useLocale();
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hours, setHours] = useState(24);
  const [reason, setReason] = useState('NOT_RECEIVED');
  const [received, setReceived] = useState('');

  const highRisk = ticket.proof?.riskTier === 'HIGH';
  const decidable = DECIDABLE.includes(ticket.status);

  const status =
    {
      WAITING_PAYMENT: t('ra.st_wait', 'Waiting for payment'),
      UNDER_REVIEW: t('ra.st_review', 'Check your bank'),
      PENDING_CLEARING: t('ra.clearing', 'Pending clearing'),
      DISPUTED: t('ra.st_dispute', 'DavinTrade is reviewing'),
      URGENT_DISPUTE: t('ra.st_urgent', 'Deadline missed'),
    }[ticket.status] ?? ticket.status;

  const send = async (
    action: string,
    body: unknown,
    done: string,
    headers?: Record<string, string>
  ): Promise<void> => {
    setBusy(true);
    setError(null);
    const answer = await callAgent<{ diverted?: boolean }>(
      `/orders/${ticket.reference}/${action}`,
      { body, headers }
    );
    setBusy(false);
    if (answer.ok) {
      onChanged(
        answer.data.diverted
          ? t(
              'ra.done_diverted',
              'Not settled: the customer has another plan. DavinTrade will contact you.'
            )
          : done
      );
      return;
    }
    setError(agentError(t, answer.code));
    if (
      answer.code === 'REMITTANCE_ORDER_STATUS_CONFLICT' ||
      answer.code === 'REMITTANCE_ALREADY_SETTLED'
    ) {
      onChanged('');
    }
  };

  const view = async (): Promise<void> => {
    setError(null);
    // Opened inside the click, or the browser blocks it as a pop-up.
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    const answer = await callAgent<{ url: string }>(
      `/orders/${ticket.reference}/proof-url`
    );
    if (answer.ok && tab) {
      tab.location.href = answer.data.url;
      return;
    }
    tab?.close();
    if (!answer.ok) setError(agentError(t, answer.code));
  };

  const sentNote = t('ra.done_sent', 'Sent to DavinTrade.');
  const flags = [
    ticket.proof?.isDuplicate &&
      t('ra.flag_dup', 'This reference or file was seen before.'),
    ticket.proof?.editorSoftware &&
      t('ra.flag_edit', 'The file was saved with an editing app.'),
    ticket.proof?.paidBeforeOrder &&
      t('ra.flag_early', 'Says it was paid before the order existed.'),
    ticket.proof?.isLateProof &&
      t('ra.flag_late', 'Sent after the order expired. DavinTrade decides.'),
  ].filter((flag): flag is string => Boolean(flag));

  return (
    <article className="space-y-3 rounded-lg border p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-mono text-sm font-semibold">{ticket.reference}</h3>
        <span className="rounded bg-muted px-2 py-0.5 text-xs">{status}</span>
      </header>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">
            {t('ra.amount', 'Amount to receive')}
          </dt>
          <dd className="text-lg font-semibold">
            {formatPayableAmount(ticket.localAmount, ticket.currency, language)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t('ra.account', 'Receiving account')}
          </dt>
          <dd>
            {ticket.account.bankOrWalletName}{' '}
            {ticket.account.displayLabelMasked}
          </dd>
        </div>
        {ticket.proof ? (
          <>
            <div>
              <dt className="text-muted-foreground">
                {t('ra.bank_ref', 'Bank reference')}
              </dt>
              <dd className="break-all font-mono">
                {ticket.proof.referenceId}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t('ra.paid_at', 'Paid at (customer says)')}
              </dt>
              <dd>{formatDateTime(ticket.proof.declaredPaidAt)}</dd>
            </div>
          </>
        ) : null}
      </dl>
      {ticket.status === 'WAITING_PAYMENT' ? (
        <p className="text-sm">
          {t('ra.pay_until', 'Customer can pay until {time}').replace(
            '{time}',
            formatDateTime(ticket.paymentExpiresAt)
          )}
        </p>
      ) : null}
      {ticket.status === 'UNDER_REVIEW' && ticket.slaDeadlineAt ? (
        <p className="text-sm font-medium">
          {t('ra.deadline', 'Answer before {time}').replace(
            '{time}',
            formatDateTime(ticket.slaDeadlineAt)
          )}
        </p>
      ) : null}
      {ticket.status === 'PENDING_CLEARING' && ticket.pendingClearingUntil ? (
        <p className="text-sm">
          {t('ra.clearing_until', 'Clearing until {time}').replace(
            '{time}',
            formatDateTime(ticket.pendingClearingUntil)
          )}
        </p>
      ) : null}
      {highRisk ? (
        <p
          role="alert"
          className="rounded-md border border-destructive bg-destructive/10 p-2 text-sm"
        >
          {t(
            'ra.risk_high',
            'High risk. Do not confirm: DavinTrade reviews this one.'
          )}
        </p>
      ) : null}
      {flags.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5 text-sm text-amber-700 dark:text-amber-300">
          {flags.map((flag) => (
            <li key={flag}>{flag}</li>
          ))}
        </ul>
      ) : null}
      {ticket.proof?.hasFile ? (
        <Button variant="outline" size="sm" onClick={() => void view()}>
          {t('ra.view_proof', 'View proof')}
        </Button>
      ) : null}

      {decidable ? (
        <div className="space-y-3 border-t pt-3">
          {!highRisk ? (
            <div className="space-y-2">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={attested}
                  onChange={(event) => setAttested(event.target.checked)}
                />
                {t(
                  'ra.attest',
                  'I checked my own bank app and the money has arrived.'
                )}
              </label>
              <Button
                disabled={busy || !attested}
                onClick={() =>
                  void send(
                    'confirm',
                    { bankChecked: true },
                    t(
                      'ra.done_confirm',
                      'Confirmed. The customer now has PRO.'
                    ),
                    { 'Idempotency-Key': crypto.randomUUID() }
                  )
                }
              >
                {t('ra.confirm', 'Confirm received')}
              </Button>
            </div>
          ) : null}
          {ticket.status === 'UNDER_REVIEW' ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={t('ra.clearing', 'Pending clearing')}
                className={inputClass}
                value={hours}
                onChange={(event) => setHours(Number(event.target.value))}
              >
                {CLEARING_HOURS.map((value) => (
                  <option key={value} value={value}>
                    {t('ra.hours_n', '{hours} hours').replace(
                      '{hours}',
                      String(value)
                    )}
                  </option>
                ))}
              </select>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void send('pending-clearing', { hours }, sentNote)
                }
              >
                {t('ra.clearing', 'Pending clearing')}
              </Button>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t('ra.reason', 'Reason')}
              className={inputClass}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            >
              <option value="NOT_RECEIVED">
                {t('ra.r_none', 'No money arrived')}
              </option>
              <option value="SENDER_MISMATCH">
                {t('ra.r_sender', 'Sender does not match')}
              </option>
              <option value="SUSPECTED_FAKE">
                {t('ra.r_fake', 'Proof looks fake')}
              </option>
              <option value="OTHER">{t('ra.r_other', 'Other reason')}</option>
            </select>
            <Button
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() =>
                void send('reject', { reasonCode: reason }, sentNote)
              }
            >
              {t('ra.not_received', 'Not received')}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label={t(
                'ra.received',
                'Amount you received ({currency})'
              ).replace('{currency}', ticket.currency)}
              placeholder={t(
                'ra.received',
                'Amount you received ({currency})'
              ).replace('{currency}', ticket.currency)}
              inputMode="decimal"
              className={inputClass}
              value={received}
              onChange={(event) => setReceived(event.target.value)}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={busy || received.trim() === ''}
              onClick={() =>
                void send(
                  'amount-mismatch',
                  { actualReceivedLocal: received.trim() },
                  sentNote
                )
              }
            >
              {t('ra.mismatch', 'Amount differs')}
            </Button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </article>
  );
}

export function AgentOrders({
  tickets,
  onRefresh,
}: {
  tickets: Ticket[];
  onRefresh: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const [notice, setNotice] = useState('');
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={onRefresh}>
          {t('Refresh')}
        </Button>
      </div>
      {notice ? (
        <p role="status" className="rounded-md border bg-muted/40 p-3 text-sm">
          {notice}
        </p>
      ) : null}
      {tickets.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('ra.no_orders', 'No open orders.')}
        </p>
      ) : null}
      {tickets.map((ticket) => (
        <TicketCard
          key={ticket.reference}
          ticket={ticket}
          onChanged={(message) => {
            setNotice(message);
            onRefresh();
          }}
        />
      ))}
    </div>
  );
}
