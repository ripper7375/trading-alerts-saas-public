'use client';

/**
 * `/checkout/transfer/{reference}`: the customer's order (WP-B2).
 *
 * Order of the screen, which matters: first WHO the seller is and what the
 * banking app will show (DavinTrade App; the configured payee name), THEN the
 * QR and the amount, so nobody is surprised by a different name at the moment
 * of paying. Everything shown comes from the server view: the amount, the
 * deadline, the QR payload and the bank details. The QR image is drawn here
 * from the payload; the payload is never built in the browser.
 *
 * While the order waits for its slip: upload (JPEG/PNG/WebP, up to 4 MB) with an
 * explicit consent to keep the image. Any other state shows a message and none
 * of the payment details.
 *
 * @module components/transfer/transfer-order-page
 */

import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

interface OrderView {
  reference: string;
  planType: string;
  priceUsd: number;
  amountThb: number;
  expiresAt: string;
  status: string;
  qrPayload: string | null;
  bank: { bankName: string; accountNumber: string; accountName: string } | null;
  notice: { seller: string; payeeName: string };
}

const STATUS_TEXT: Record<string, [string, string]> = {
  PENDING_REVIEW: [
    'transfer.status_pending',
    'We received your slip and are checking your payment.',
  ],
  EXPIRED: [
    'transfer.status_expired',
    'This order has expired. Please start a new one.',
  ],
  APPROVED: ['transfer.status_approved', 'Payment confirmed. Thank you!'],
};
const CLOSED: [string, string] = [
  'transfer.status_closed',
  'This order is closed. If you have paid, please contact support.',
];

export function TransferOrderPage({
  reference,
}: {
  reference: string;
}): React.ReactElement {
  const { t, formatDateTime, language } = useLocale();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);

  const generic = t(
    'transfer.error_generic',
    'Something went wrong. Please try again.'
  );

  const load = useCallback(async (): Promise<void> => {
    try {
      const response = await fetch(
        `/api/payments/transfer/orders/${encodeURIComponent(reference)}`,
        { cache: 'no-store' }
      );
      if (!response.ok) throw new Error('load failed');
      setOrder((await response.json()) as OrderView);
      setError(null);
    } catch {
      setOrder(null);
      setError(generic);
    }
  }, [reference, generic]);

  useEffect(() => {
    void load();
  }, [load]);

  const payload = order?.qrPayload ?? null;
  useEffect(() => {
    let cancelled = false;
    if (!payload) {
      setQr(null);
      return;
    }
    QRCode.toDataURL(payload, { margin: 1, width: 240 })
      .then((url) => {
        if (!cancelled) setQr(url);
      })
      .catch(() => {
        if (!cancelled) setQr(null);
      });
    return () => {
      cancelled = true;
    };
  }, [payload]);

  const send = async (): Promise<void> => {
    if (!file || !consent || busy) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('file', file);
      form.set('consent', 'true');
      const response = await fetch(
        `/api/payments/transfer/orders/${encodeURIComponent(reference)}/slip`,
        { method: 'POST', body: form }
      );
      if (response.status === 204 || response.ok) {
        setFile(null);
        setConsent(false);
        await load();
      } else {
        const body = (await response.json().catch(() => null)) as {
          code?: string;
        } | null;
        setError(
          body?.code === 'SLIP_REUSED'
            ? t(
                'transfer.error_slip_reused',
                'This slip was already used for another order.'
              )
            : body?.code === 'NOT_AN_IMAGE' || body?.code === 'TOO_LARGE'
              ? t(
                  'transfer.error_bad_file',
                  'That file cannot be used. Upload a JPEG, PNG or WebP image up to 4 MB.'
                )
              : generic
        );
      }
    } catch {
      setError(generic);
    }
    setBusy(false);
  };

  if (!order) {
    return (
      <div className="mx-auto max-w-xl p-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  }

  const status =
    STATUS_TEXT[order.status] ??
    (order.status === 'AWAITING_SLIP' ? null : CLOSED);
  const amount = new Intl.NumberFormat(language ?? 'en-US', {
    style: 'currency',
    currency: 'THB',
    maximumFractionDigits: 0,
  }).format(order.amountThb);

  return (
    <div className="mx-auto max-w-xl space-y-6 p-4">
      <h1 className="text-2xl font-bold text-foreground">
        {t('transfer.title', 'Pay by bank transfer')}
      </h1>

      <p className="rounded-lg border border-border bg-muted/30 p-4 text-sm text-foreground">
        {t(
          'transfer.seller_notice',
          'The seller is ดาวินเทรดแอป (DavinTrade App). Your banking app will show the receiving name “{payee}”. This is expected.'
        ).replace('{payee}', order.notice.payeeName)}
      </p>

      <dl className="grid gap-3 text-sm">
        <div>
          <dt className="text-muted-foreground">
            {t('transfer.amount_label', 'Amount to pay')}
          </dt>
          <dd className="text-2xl font-bold text-foreground">{amount}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t('transfer.reference_label', 'Order reference')}
          </dt>
          <dd className="font-mono text-foreground">{order.reference}</dd>
        </div>
      </dl>

      {status && (
        <p role="status" className="text-sm text-foreground">
          {t(status[0], status[1])}
        </p>
      )}

      {order.status === 'AWAITING_SLIP' && (
        <>
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr}
              alt={t(
                'transfer.scan_qr',
                'Scan this PromptPay QR code with your banking app.'
              )}
              width={240}
              height={240}
              className="mx-auto rounded-lg border border-border bg-white p-2"
            />
          )}
          <p className="text-sm text-muted-foreground">
            {t(
              'transfer.deadline',
              'Pay before {date}. The amount is locked until then.'
            ).replace('{date}', formatDateTime(order.expiresAt))}
          </p>

          {order.bank && (
            <div className="text-sm">
              <p className="mb-1 text-muted-foreground">
                {t('transfer.bank_details', 'Or transfer to this bank account')}
              </p>
              <p className="text-foreground">{order.bank.bankName}</p>
              <p className="font-mono text-foreground">
                {order.bank.accountNumber}
              </p>
              <p className="text-foreground">{order.bank.accountName}</p>
            </div>
          )}

          <div className="space-y-3 border-t border-border pt-4">
            <label className="block text-sm font-medium text-foreground">
              {t('transfer.upload_slip', 'Upload your payment slip')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="mt-2 block w-full text-sm"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              {t('transfer.slip_hint', 'JPEG, PNG or WebP, up to 4 MB.')}
            </p>
            <label className="flex items-start gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
                className="mt-1"
              />
              {t(
                'transfer.consent',
                'I agree that DavinTrade keeps this image to confirm my payment.'
              )}
            </label>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button
              className="w-full"
              disabled={!file || !consent || busy}
              onClick={() => void send()}
            >
              {t('transfer.submit_slip', 'Send slip')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
