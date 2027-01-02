'use client';

/**
 * The three wallet buckets, top-up report, withdrawal request and history (Remittance Agent M4c).
 * A withdrawal needs a fresh authenticator code and carries an `Idempotency-Key`.
 */

import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import { callAgent, callWithStepUp } from './api';
import { agentError } from './errors';

export interface Wallet {
  lockedDepositUsdt: string;
  availableFloatUsdt: string;
  pendingReservedUsdt: string;
  belowReplenishThreshold: boolean;
}

interface Funding {
  rails: string[];
  minTopupUsd: string;
  tronAddress: string | null;
  wiseInstructions: string | null;
  topups: Array<{
    reference: string;
    status: string;
    expectedUsd: string;
    createdAt: string;
  }>;
  withdrawals: Array<{
    id: string;
    status: string;
    amountUsdt: string;
    createdAt: string;
  }>;
}

const inputClass = 'mt-1 block w-full rounded-md border bg-background p-2';
const RAIL_NAMES: Record<string, string> = {
  USDT: 'USDT (TRC-20)',
  WISE_BUSINESS: 'Wise',
};

export function AgentWallet({
  wallet,
  onChanged,
}: {
  wallet: Wallet;
  onChanged: () => void;
}): React.ReactElement {
  const { t, formatDateTime } = useLocale();
  const [funding, setFunding] = useState<Funding | null>(null);
  const [rail, setRail] = useState('USDT');
  const [withdrawRail, setWithdrawRail] = useState('USDT');
  const [reference, setReference] = useState('');
  const [sent, setSent] = useState('');
  const [amount, setAmount] = useState('');
  const [destination, setDestination] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const answer = await callAgent<Funding>('/funding');
    if (answer.ok) {
      setFunding(answer.data);
      // A country without USDT starts on the rail it does have.
      setRail((current) =>
        answer.data.rails.includes(current)
          ? current
          : (answer.data.rails[0] ?? current)
      );
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const done = async (ok: boolean, errorCode: string): Promise<void> => {
    setBusy(false);
    setMessage(ok ? t('ra.done_sent', 'Sent to DavinTrade.') : errorCode);
    if (ok) {
      await load();
      onChanged();
    }
  };

  const topup = async (): Promise<void> => {
    setBusy(true);
    const answer = await callAgent('/topups', {
      body: {
        rail,
        ...(rail === 'USDT' ? { network: 'TRC20' } : {}),
        txHashOrProviderRef: reference.trim(),
        expectedUsdValue: sent.trim(),
      },
    });
    if (answer.ok) {
      setReference('');
      setSent('');
    }
    await done(answer.ok, answer.ok ? '' : agentError(t, answer.code));
  };

  const withdraw = async (): Promise<void> => {
    setBusy(true);
    const answer = await callWithStepUp(
      code,
      '/withdrawals',
      {
        amountUsdt: amount.trim(),
        rail: withdrawRail,
        ...(withdrawRail === 'USDT' ? { network: 'TRC20' } : {}),
        destination: destination.trim(),
      },
      { 'Idempotency-Key': crypto.randomUUID() }
    );
    setCode('');
    if (answer.ok) {
      setAmount('');
      setDestination('');
    }
    await done(answer.ok, answer.ok ? '' : agentError(t, answer.code));
  };

  const buckets = [
    [t('ra.b_float', 'Available float'), wallet.availableFloatUsdt],
    [t('ra.b_pending', 'Reserved for open orders'), wallet.pendingReservedUsdt],
    [t('ra.b_locked', 'Security deposit'), wallet.lockedDepositUsdt],
  ];
  const statusName = (status: string): string => {
    if (status === 'CONFIRMED' || status === 'PAID') {
      return t('ra.tx_done', 'Done');
    }
    if (status === 'REJECTED') return t('ra.tx_rejected', 'Rejected');
    if (status === 'CANCELLED') return t('ra.tx_cancel', 'Cancelled');
    return t('ra.tx_pending', 'Pending');
  };
  const address =
    rail === 'USDT' ? funding?.tronAddress : funding?.wiseInstructions;
  const railSelect = (
    label: string,
    value: string,
    values: string[],
    onChange: (next: string) => void
  ) => (
    <select
      aria-label={label}
      className={inputClass}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {values
        .filter((name) => name in RAIL_NAMES)
        .map((name) => (
          <option key={name} value={name}>
            {RAIL_NAMES[name]}
          </option>
        ))}
    </select>
  );

  return (
    <div className="space-y-6">
      <dl className="grid gap-3 sm:grid-cols-3">
        {buckets.map(([label, value]) => (
          <div key={label} className="rounded-lg border p-3">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold" dir="ltr">
              {value} USDT
            </dd>
          </div>
        ))}
      </dl>
      {wallet.belowReplenishThreshold ? (
        <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">
          {t('ra.low', 'Your float is low. Top up to keep receiving orders.')}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}

      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void topup();
        }}
      >
        <h3 className="font-semibold">{t('ra.topup', 'Top up')}</h3>
        {railSelect(
          t('ra.topup', 'Top up'),
          rail,
          funding?.rails ?? [],
          setRail
        )}
        {address ? (
          <p className="text-sm">
            {t('ra.topup_to', 'Send {rail} to:').replace(
              '{rail}',
              RAIL_NAMES[rail] ?? rail
            )}{' '}
            <span className="break-all font-mono">{address}</span>
            <span className="block text-muted-foreground">
              {t('ra.min', 'Minimum: {amount} USD').replace(
                '{amount}',
                funding?.minTopupUsd ?? ''
              )}
            </span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t(
              'ra.topup_unset',
              'Top-up details are not available yet. Contact DavinTrade.'
            )}
          </p>
        )}
        <label className="block text-sm">
          {t('ra.txref', 'Transaction hash or reference')}
          <input
            required
            autoComplete="off"
            className={inputClass}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </label>
        <label className="block text-sm">
          {t('ra.usd', 'Amount sent (USD)')}
          <input
            required
            inputMode="decimal"
            className={inputClass}
            value={sent}
            onChange={(event) => setSent(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={busy || !address}>
          {t('ra.submit_topup', 'Report top-up')}
        </Button>
      </form>

      <form
        className="space-y-3 border-t pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void withdraw();
        }}
      >
        <h3 className="font-semibold">{t('ra.withdraw', 'Withdraw')}</h3>
        {railSelect(
          t('ra.withdraw', 'Withdraw'),
          withdrawRail,
          Object.keys(RAIL_NAMES),
          setWithdrawRail
        )}
        <label className="block text-sm">
          {t('ra.wd_amount', 'Amount (USDT)')}
          <input
            required
            inputMode="decimal"
            className={inputClass}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <label className="block text-sm">
          {withdrawRail === 'USDT'
            ? t('ra.wd_dest_trc', 'Your TRON (TRC-20) address')
            : t('ra.wd_dest_wise', 'Your Wise e-mail or account reference')}
          <input
            required
            autoComplete="off"
            className={inputClass}
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
          />
        </label>
        <label className="block text-sm">
          {t('ra.code', 'Authenticator code')}
          <input
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            className={inputClass}
            value={code}
            onChange={(event) => setCode(event.target.value.trim())}
          />
        </label>
        <Button type="submit" disabled={busy || !/^\d{6}$/.test(code)}>
          {t('ra.submit_wd', 'Request withdrawal')}
        </Button>
      </form>

      {funding && funding.topups.length + funding.withdrawals.length > 0 ? (
        <div className="space-y-2 border-t pt-4 text-sm">
          <h3 className="font-semibold">{t('ra.history', 'History')}</h3>
          {funding.topups.map((row) => (
            <p key={row.reference}>
              {formatDateTime(row.createdAt)} · {t('ra.topup', 'Top up')} ·{' '}
              <span dir="ltr">{row.expectedUsd} USD</span> ·{' '}
              {statusName(row.status)}
            </p>
          ))}
          {funding.withdrawals.map((row) => (
            <p key={row.id}>
              {formatDateTime(row.createdAt)} · {t('ra.withdraw', 'Withdraw')} ·{' '}
              <span dir="ltr">{row.amountUsdt} USDT</span> ·{' '}
              {statusName(row.status)}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
