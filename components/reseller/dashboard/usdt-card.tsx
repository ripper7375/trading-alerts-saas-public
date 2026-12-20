'use client';

/**
 * "Pay with USDT/TRC-20" (Milestone 6a): the reseller declares a transfer for the codes selected
 * above. Nothing is unlocked here: an admin checks the transfer and confirms it in the 10:00 ICT
 * activation batch. The amount shown is a preview; the server computes its own.
 */

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import { TRON_ADDRESS_PATTERN, normalizeTxid } from '@/lib/reseller/usdt';

import { portalPost } from './types';

export interface UsdtSubmitted {
  cutoffBatchDate: string | null;
  walletMismatch: boolean;
}

export function UsdtCard({
  codeIds,
  totalUsdt,
  registeredWallet,
  onSubmitted,
  onChanged,
}: {
  codeIds: string[];
  totalUsdt: number;
  registeredWallet: string | null;
  onSubmitted: (result: UsdtSubmitted) => void;
  onChanged: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const [txid, setTxid] = useState('');
  const [source, setSource] = useState('');
  const [sentAt, setSentAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sourceText = source.trim();
  const ready =
    codeIds.length > 0 &&
    normalizeTxid(txid) !== null &&
    (sourceText === '' || TRON_ADDRESS_PATTERN.test(sourceText));

  const submit = async (): Promise<void> => {
    setError(null);
    const remittedAt = sentAt ? new Date(sentAt) : null;
    if (remittedAt && Number.isNaN(remittedAt.getTime())) {
      setError(
        t(
          'reseller.usdt.error.date',
          'The transfer date must be within the last 90 days and not in the future.'
        )
      );
      return;
    }
    setBusy(true);
    const reply = await portalPost<{
      cutoffBatchDate?: string | null;
      warnings?: string[];
    }>('/api/reseller/settlements/usdt-submit', {
      codeIds,
      txid: txid.trim(),
      ...(sourceText ? { sourceAddress: sourceText } : {}),
      ...(remittedAt ? { remittedAt: remittedAt.toISOString() } : {}),
    });
    setBusy(false);
    if (reply.ok) {
      setTxid('');
      setSource('');
      setSentAt('');
      onSubmitted({
        cutoffBatchDate: reply.data.cutoffBatchDate ?? null,
        walletMismatch: (reply.data.warnings ?? []).includes(
          'SOURCE_WALLET_MISMATCH'
        ),
      });
      onChanged();
      return;
    }
    const code = reply.data.code;
    setError(
      code === 'DUPLICATE_PAYMENT_PROOF'
        ? t('reseller.usdt.error.duplicate', 'That TXID was already submitted.')
        : code === 'CODES_NOT_AVAILABLE'
          ? t(
              'reseller.pay.error.codes',
              'Some of these codes can no longer be paid for. Refresh and choose again.'
            )
          : code === 'CONTRACT_NOT_ACTIVE'
            ? t(
                'reseller.pay.error.contract',
                'Your contract is not active, so payment is not possible.'
              )
            : code === 'INVALID_REMITTED_AT'
              ? t(
                  'reseller.usdt.error.date',
                  'The transfer date must be within the last 90 days and not in the future.'
                )
              : code === 'INVALID_INPUT'
                ? t(
                    'reseller.usdt.error.txid',
                    'Check the TXID and the wallet address.'
                  )
                : reply.status === 429
                  ? t(
                      'reseller.pay.error.rate',
                      'Too many attempts. Please wait a while and try again.'
                    )
                  : t(
                      'reseller.usdt.error.generic',
                      'The transfer could not be submitted. Please try again.'
                    )
    );
    onChanged();
  };

  const inputClass =
    'w-full rounded-md border border-border bg-background px-2 py-1 text-sm';

  return (
    <div
      className="mt-4 space-y-3 rounded-md bg-muted p-4"
      data-testid="reseller-usdt-box"
    >
      <h3 className="font-medium text-foreground">
        {t('reseller.usdt.title', 'Pay with USDT (TRC-20)')}
      </h3>
      <p className="text-sm text-foreground">
        {t(
          'reseller.usdt.note',
          "Send net USDT/TRC-20 (sender pays network fee). Submissions <= 09:00 ICT (UTC+7) enter today's 10:00 ICT activation batch; later submissions enter tomorrow's."
        )}
      </p>
      <p className="text-sm text-muted-foreground">
        {t(
          'reseller.usdt.destination',
          'Send to the USDT wallet DavinTrade gave you, then submit the transaction ID here for the codes selected above.'
        )}
      </p>
      <p className="text-sm font-medium text-foreground">
        {t('reseller.usdt.amount', 'Amount to send: {total} USDT').replace(
          '{total}',
          totalUsdt.toFixed(2)
        )}
      </p>
      <label className="block space-y-1 text-sm text-foreground">
        <span>{t('reseller.usdt.txid', 'Transaction ID (TXID)')}</span>
        <input
          className={`${inputClass} font-mono`}
          value={txid}
          onChange={(e) => setTxid(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          dir="ltr"
          maxLength={80}
        />
        <span className="block text-xs text-muted-foreground">
          {t(
            'reseller.usdt.txid_hint',
            '64 letters and numbers, from your wallet or a TRON explorer.'
          )}
        </span>
      </label>
      <label className="block space-y-1 text-sm text-foreground">
        <span>
          {t('reseller.usdt.source', 'Sending wallet address (optional)')}
        </span>
        <input
          className={`${inputClass} font-mono`}
          value={source}
          onChange={(e) => setSource(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          dir="ltr"
          maxLength={48}
        />
        {registeredWallet ? (
          <span className="block break-all text-xs text-muted-foreground">
            {t(
              'reseller.usdt.registered',
              'Your registered wallet: {address}'
            ).replace('{address}', registeredWallet)}
          </span>
        ) : null}
      </label>
      <label className="block space-y-1 text-sm text-foreground">
        <span>
          {t('reseller.usdt.sent_at', 'Date and time you sent it (optional)')}
        </span>
        <input
          type="datetime-local"
          className={inputClass}
          value={sentAt}
          onChange={(e) => setSentAt(e.target.value)}
        />
      </label>
      <Button type="button" disabled={!ready || busy} onClick={submit}>
        {busy
          ? t('reseller.usdt.submitting', 'Submitting...')
          : t('reseller.usdt.submit', 'Submit transfer')}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
