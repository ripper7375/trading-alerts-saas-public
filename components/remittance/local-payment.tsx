'use client';

/**
 * The signed-in customer's side of `/pay/local` (Remittance Agent M4b): open a payment order, show
 * what to send and where, and take the proof. The account appears only on an open order whose
 * account may be paid (`paymentBlocked`); everything is decided by the server, this only shows it.
 *
 * The order reference is kept in `localStorage`, so the order is still there after a visit to the
 * banking app closes the page. Only its owner can read it.
 */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import { formatPayableAmount } from '@/lib/i18n/format-local-amount';
import {
  LATE_PROOF_WINDOW_MS,
  PROOF_MAX_BYTES,
  PROOF_MIME_TYPES,
} from '@/lib/remittance/proof-contract';

const STORAGE_KEY = 'davin_remit_order';
const ORDERS_URL = '/api/remittance/orders';
const MEGABYTE = 1024 * 1024;

interface OrderView {
  reference: string;
  status: string;
  currency: string;
  localAmount: string;
  uniqueCode: number | null;
  paymentExpiresAt: string;
  newPayee: boolean;
  paymentBlocked: boolean;
  payment: {
    railCode: string;
    bankOrWalletName: string;
    holderName: string;
    accountIdentifier: string;
    details: unknown;
  } | null;
}

type Answer<T> = { ok: true; data: T } | { ok: false; code: string };

async function call<T>(url: string, body?: unknown): Promise<Answer<T>> {
  try {
    const response = await fetch(
      url,
      body === undefined
        ? { cache: 'no-store' }
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
    );
    const data = (await response.json().catch(() => ({}))) as T & {
      code?: string;
    };
    return response.ok
      ? { ok: true, data }
      : { ok: false, code: data.code ?? String(response.status) };
  } catch {
    return { ok: false, code: 'NETWORK' };
  }
}

const storage = {
  read(): string | null {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  },
  write(reference: string | null): void {
    try {
      if (reference) window.localStorage.setItem(STORAGE_KEY, reference);
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Private mode: the order is found again by choosing the country.
    }
  },
};

/** Still something to show: open, being decided, or inside the late-proof window. */
function worthRestoring(order: OrderView): boolean {
  if (order.status === 'EXPIRED') {
    return (
      Date.now() - Date.parse(order.paymentExpiresAt) <= LATE_PROOF_WINDOW_MS
    );
  }
  return [
    'WAITING_PAYMENT',
    'UNDER_REVIEW',
    'PENDING_CLEARING',
    'DISPUTED',
    'URGENT_DISPUTE',
  ].includes(order.status);
}

const clock = (milliseconds: number): string => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** The admin's extra account fields (branch, code), when they are plain text. */
function extraDetails(details: unknown): Array<[string, string]> {
  if (!details || typeof details !== 'object') return [];
  return Object.entries(details).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string'
  );
}

export function LocalPayment({
  countryCode,
  entrySource,
}: {
  countryCode: string;
  entrySource: string;
}): React.ReactElement {
  const { t, language, formatDateTime } = useLocale();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const show = useCallback((next: OrderView | null) => {
    storage.write(next?.reference ?? null);
    setNow(Date.now());
    setOrder(next);
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      const reference = storage.read();
      const answer = reference
        ? await call<OrderView>(`${ORDERS_URL}/${reference}`)
        : null;
      if (!live) return;
      if (answer?.ok && worthRestoring(answer.data)) show(answer.data);
      // A failed read keeps the reference for the next visit; a 404 does not.
      else if (answer?.ok || answer?.code === 'REMITTANCE_ORDER_NOT_FOUND') {
        storage.write(null);
      }
      setRestoring(false);
    })();
    return () => {
      live = false;
    };
  }, [show]);

  const waiting = order?.status === 'WAITING_PAYMENT';
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const start = async (): Promise<void> => {
    setBusy(true);
    setErrorCode(null);
    const answer = await call<OrderView>(ORDERS_URL, {
      countryCode,
      entrySource,
    });
    if (answer.ok) show(answer.data);
    else setErrorCode(answer.code);
    setBusy(false);
  };

  /**
   * A proof that was refused, or whose answer was lost, may still have moved the order: show what
   * the server says it is now. An order that has moved past paying needs no error above it.
   */
  const failed = async (code: string, url: string): Promise<void> => {
    const current = await call<OrderView>(url);
    if (current.ok) show(current.data);
    const moved =
      current.ok &&
      !['WAITING_PAYMENT', 'EXPIRED'].includes(current.data.status);
    setErrorCode(moved ? null : code);
    setBusy(false);
  };

  const sendProof = async (form: HTMLFormElement): Promise<void> => {
    if (!order) return;
    const field = (name: string) =>
      form.elements.namedItem(name) as HTMLInputElement;
    const file = field('file').files?.[0];
    if (
      !file ||
      file.size === 0 ||
      file.size > PROOF_MAX_BYTES ||
      !(PROOF_MIME_TYPES as readonly string[]).includes(file.type)
    ) {
      setErrorCode('REMITTANCE_PROOF_TYPE');
      return;
    }
    // `datetime-local` is the visitor's own wall clock, which `Date` reads as such.
    const paidAt = new Date(field('paidAt').value);
    if (Number.isNaN(paidAt.getTime())) {
      setErrorCode('INVALID_INPUT');
      return;
    }

    setBusy(true);
    setErrorCode(null);
    const base = `${ORDERS_URL}/${order.reference}`;
    const upload = await call<{
      intentId: string;
      uploadUrl: string;
      headers: Record<string, string>;
      purpose: 'CUSTOMER_PROOF' | 'LATE_PROOF';
    }>(`${base}/proof-upload-url`, {
      contentType: file.type,
      byteSize: file.size,
    });
    if (!upload.ok) {
      await failed(upload.code, base);
      return;
    }
    const stored = await fetch(upload.data.uploadUrl, {
      method: 'PUT',
      headers: upload.data.headers,
      body: file,
    }).then(
      (response) => response.ok,
      () => false
    );
    if (!stored) {
      setErrorCode('REMITTANCE_PROOF_NOT_UPLOADED');
      setBusy(false);
      return;
    }
    const committed = await call<OrderView>(
      `${base}/${upload.data.purpose === 'LATE_PROOF' ? 'late-proof' : 'proof'}`,
      {
        intentId: upload.data.intentId,
        referenceId: field('referenceId').value,
        declaredPaidAt: paidAt.toISOString(),
        consent: true,
      }
    );
    if (!committed.ok) {
      await failed(committed.code, base);
      return;
    }
    show(committed.data);
    setBusy(false);
  };

  const megabytes = String(Math.floor(PROOF_MAX_BYTES / MEGABYTE));
  const explain = (code: string): string => {
    switch (code) {
      case 'UNAUTHORIZED':
      case '401':
        return t('remit.err_sign_in', 'Your session has ended. Sign in again.');
      case 'ACCOUNT_INACTIVE':
      case 'REMITTANCE_BLOCKED':
        return t('remit.err_account', 'This account cannot use local payment.');
      case 'LIVE_CARD_SUBSCRIPTION':
      case 'PARTNER_PLAN_ACTIVE':
      case 'OTHER_PREPAID_PLAN_ACTIVE':
        return t(
          'remit.err_plan',
          'This account already has a PRO plan that a local payment cannot add to.'
        );
      case 'ORDER_IN_REVIEW':
        return t(
          'remit.err_in_review',
          'You already have a payment order that is not finished.'
        );
      case 'REMITTANCE_ORDER_RATE_LIMITED':
      case 'REMITTANCE_PROOF_RATE_LIMITED':
        return t(
          'remit.err_rate',
          'Too many attempts. Please try again later.'
        );
      case 'REMITTANCE_PROOF_TYPE':
      case 'REMITTANCE_PROOF_TOO_LARGE':
      case 'REMITTANCE_PROOF_UNREADABLE':
      case 'REMITTANCE_PROOF_UNSAFE_PDF':
      case 'REMITTANCE_PROOF_ENCRYPTED_PDF':
        return t(
          'remit.err_file',
          'This file cannot be accepted. Upload a JPEG, PNG, WebP or PDF of up to {size} MB. A screenshot works best.'
        ).replace('{size}', megabytes);
      case 'REMITTANCE_REFERENCE_INVALID':
        return t('remit.err_reference', 'Check the transaction reference.');
      case 'REMITTANCE_PROOF_NOT_UPLOADED':
      case 'REMITTANCE_UPLOAD_EXPIRED':
        return t(
          'remit.err_upload_again',
          'The upload did not finish. Choose the file again.'
        );
      case 'REMITTANCE_PROOF_NOT_ACCEPTED':
      case 'REMITTANCE_PROOF_ALREADY_SUBMITTED':
        return t(
          'remit.err_not_accepted',
          'This order no longer accepts a proof.'
        );
      case 'REMITTANCE_UNAVAILABLE':
      case 'REMITTANCE_NO_AGENT_AVAILABLE':
      case 'REMITTANCE_PRICING_UNSET':
      case 'REMITTANCE_FX_UNAVAILABLE':
      case 'REMITTANCE_PROOF_UNAVAILABLE':
      case 'QUEUE_NOT_CONFIGURED':
      case 'RATE_LIMIT_UNAVAILABLE':
      case 'GATEWAY_TIMEOUT':
        return t(
          'remit.unavailable',
          'Local payment is not available right now. Please try again later.'
        );
      default:
        return t(
          'remit.err_generic',
          'Something went wrong. Please try again.'
        );
    }
  };

  const alert = errorCode ? (
    <p
      role="alert"
      className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive"
    >
      {explain(errorCode)}
    </p>
  ) : null;

  if (restoring) {
    return <p role="status">{t('Loading...')}</p>;
  }

  const startButton = (label: string) => (
    <Button type="button" onClick={() => void start()} disabled={busy}>
      {busy ? t('Loading...') : label}
    </Button>
  );

  if (!order) {
    return (
      <div className="space-y-3">
        {startButton(t('remit.get_details', 'Get payment details'))}
        {alert}
      </div>
    );
  }

  const remaining = Date.parse(order.paymentExpiresAt) - now;
  // The countdown ends the order here before the server's job does.
  const status = waiting && remaining <= 0 ? 'EXPIRED' : order.status;
  const newOrder = startButton(t('remit.new_order', 'Start a new order'));

  const proofForm = (
    <form
      className="space-y-3 border-t pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        void sendProof(event.currentTarget);
      }}
    >
      <h3 className="font-semibold text-foreground">
        {t('remit.proof_title', 'Upload your proof of payment')}
      </h3>
      <label className="block text-sm">
        {t(
          'remit.proof_file',
          'Screenshot or PDF of the transfer (up to {size} MB)'
        ).replace('{size}', megabytes)}
        <input
          type="file"
          name="file"
          required
          accept={PROOF_MIME_TYPES.join(',')}
          className="mt-1 block w-full text-sm"
        />
      </label>
      <label className="block text-sm">
        {t(
          'remit.proof_reference',
          'Transaction reference from your bank or wallet'
        )}
        <input
          type="text"
          name="referenceId"
          required
          minLength={4}
          maxLength={64}
          autoComplete="off"
          className="mt-1 block w-full rounded-md border bg-background p-2"
        />
      </label>
      <label className="block text-sm">
        {t('remit.proof_paid_at', 'Date and time you paid')}
        <input
          type="datetime-local"
          name="paidAt"
          required
          className="mt-1 block w-full rounded-md border bg-background p-2"
        />
      </label>
      <label className="flex gap-2 text-sm">
        <input type="checkbox" name="consent" required className="mt-1" />
        <span>
          {t(
            'remit.proof_consent',
            'I made this payment. I agree that DavinTrade and its payment partner check this proof.'
          )}{' '}
          <Link href="/privacy" className="underline">
            {t('Privacy Policy')}
          </Link>
        </span>
      </label>
      <Button type="submit" disabled={busy}>
        {busy ? t('Loading...') : t('remit.proof_submit', 'Send proof')}
      </Button>
    </form>
  );

  const note = (text: string) => <p role="status">{text}</p>;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t('transfer.reference_label', 'Order reference')}:{' '}
        <code className="font-mono text-foreground">{order.reference}</code>
      </p>

      {status === 'WAITING_PAYMENT' && order.paymentBlocked ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive p-4 font-semibold text-destructive"
        >
          {t(
            'remit.blocked',
            'Do not send money for this order. The receiving account is not available. Please contact support.'
          )}
        </p>
      ) : null}

      {status === 'WAITING_PAYMENT' && order.payment ? (
        <>
          <div>
            <p className="text-sm text-muted-foreground">
              {t('remit.send_exact', 'Send exactly this amount')}
            </p>
            <p className="text-3xl font-bold text-foreground">
              {formatPayableAmount(order.localAmount, order.currency, language)}
            </p>
            {order.uniqueCode !== null ? (
              <p className="text-sm">
                {t(
                  'remit.unique_code',
                  'Send the full amount, including the last digits, so your payment can be matched.'
                )}
              </p>
            ) : null}
          </div>
          <dl className="grid gap-2 rounded-lg border p-4 sm:grid-cols-[max-content_1fr] sm:gap-x-6">
            {[
              [
                t('remit.bank', 'Bank or wallet'),
                `${order.payment.bankOrWalletName} (${order.payment.railCode})`,
              ],
              [
                t('remit.account_name', 'Account name'),
                order.payment.holderName,
              ],
              [
                t('remit.account_number', 'Account number'),
                order.payment.accountIdentifier,
              ],
              ...extraDetails(order.payment.details),
            ].map(([term, value]) => (
              <div key={term} className="contents">
                <dt className="text-sm text-muted-foreground">{term}</dt>
                <dd className="break-all font-medium text-foreground">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {order.newPayee ? (
            <p className="rounded-lg border bg-muted/40 p-3 text-sm">
              {t(
                'remit.new_payee',
                'First payment to this account? Some banks limit transfers to a new payee for a day. Check your limit before you send.'
              )}
            </p>
          ) : null}
          <p className="text-sm">
            {t('remit.time_left', 'Time left to pay')}:{' '}
            <span role="timer" className="font-mono font-semibold">
              {clock(remaining)}
            </span>
            <span className="block text-muted-foreground">
              {t('remit.pay_before', 'Pay before {time}').replace(
                '{time}',
                formatDateTime(order.paymentExpiresAt)
              )}
            </span>
          </p>
          {proofForm}
        </>
      ) : null}

      {status === 'EXPIRED' ? (
        <>
          {note(
            t(
              'remit.expired',
              'The time to pay this order has ended. Do not send money now.'
            )
          )}
          {now - Date.parse(order.paymentExpiresAt) <= LATE_PROOF_WINDOW_MS ? (
            <>
              <p className="text-sm">
                {t(
                  'remit.late_hint',
                  'Already paid? You can still upload your proof until {time}.'
                ).replace(
                  '{time}',
                  formatDateTime(
                    Date.parse(order.paymentExpiresAt) + LATE_PROOF_WINDOW_MS
                  )
                )}
              </p>
              {proofForm}
            </>
          ) : null}
          {newOrder}
        </>
      ) : null}

      {status === 'UNDER_REVIEW' || status === 'PENDING_CLEARING'
        ? note(
            t(
              'remit.under_review',
              'We have your proof. It is being checked. You will get an email when your PRO pass starts.'
            )
          )
        : null}
      {status === 'DISPUTED' || status === 'URGENT_DISPUTE'
        ? note(
            t('remit.disputed', 'Your payment is being reviewed by our team.')
          )
        : null}
      {status === 'CONFIRMED' ? (
        <>
          {note(
            t(
              'remit.confirmed',
              'Your payment is confirmed and your PRO pass is active.'
            )
          )}
          <Button asChild variant="outline">
            <Link href="/settings/billing">
              {t('remit.view_billing', 'View billing')}
            </Link>
          </Button>
        </>
      ) : null}
      {status === 'REJECTED' || status === 'APPEAL_REVOKED' ? (
        <>
          {note(t('remit.closed', 'This order is closed.'))}
          {newOrder}
        </>
      ) : null}
      {alert}
    </div>
  );
}
