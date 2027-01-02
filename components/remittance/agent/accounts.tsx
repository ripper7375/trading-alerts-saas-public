'use client';

/**
 * The agent's receiving accounts (Remittance Agent M4c). Numbers are shown masked. Adding or
 * pausing one needs a fresh authenticator code; a new account waits for the admin's test transfer.
 */

import { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import { callAgent, callWithStepUp } from './api';
import { agentError } from './errors';

interface Account {
  id: string;
  railCode: string;
  bankOrWalletName: string;
  holderNameLegal: string;
  displayLabelMasked: string;
  status: string;
}

const FIELDS = [
  ['railCode', 'ra.rail', 'Bank or wallet code'],
  ['bankOrWalletName', 'ra.bank', 'Bank or wallet name'],
  ['holderNameLegal', 'ra.holder', 'Account holder name'],
  ['accountIdentifier', 'ra.number', 'Account number'],
] as const;

const inputClass = 'mt-1 block w-full rounded-md border bg-background p-2';

export function AgentAccounts(): React.ReactElement {
  const { t } = useLocale();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [railCodes, setRailCodes] = useState<string[]>([]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const answer = await callAgent<{
      accounts: Account[];
      railCodes: string[];
    }>('/rail-accounts');
    if (answer.ok) {
      setAccounts(answer.data.accounts);
      setRailCodes(answer.data.railCodes);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const change = async (body: unknown): Promise<boolean> => {
    setBusy(true);
    setMessage('');
    const answer = await callWithStepUp(code, '/rail-accounts', body);
    setBusy(false);
    // An authenticator code is good once.
    setCode('');
    if (!answer.ok) {
      setMessage(agentError(t, answer.code));
      return false;
    }
    setMessage(t('ra.saved', 'Saved.'));
    await load();
    return true;
  };

  const statusName = (status: string): string =>
    ({
      DRAFT: t('ra.acc_draft', 'Waiting for a test transfer'),
      ACTIVE: t('Active'),
      PAUSED: t('ra.acc_paused', 'Paused'),
      FROZEN: t('ra.acc_frozen', 'Frozen'),
      RETIRED: t('ra.acc_retired', 'Closed'),
    })[status] ?? status;

  const codeReady = /^\d{6}$/.test(code);

  return (
    <div className="space-y-4">
      <label className="block text-sm">
        {t('ra.code', 'Authenticator code')}
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          className={inputClass}
          value={code}
          onChange={(event) => setCode(event.target.value.trim())}
        />
      </label>
      {message ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      <ul className="space-y-2">
        {accounts.map((account) => (
          <li
            key={account.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"
          >
            <span>
              {account.bankOrWalletName} {account.displayLabelMasked} ·{' '}
              {account.holderNameLegal}
              <span className="block text-muted-foreground">
                {statusName(account.status)}
              </span>
            </span>
            {account.status === 'ACTIVE' || account.status === 'DRAFT' ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !codeReady}
                onClick={() =>
                  void change({ action: 'pause', railAccountId: account.id })
                }
              >
                {t('ra.pause', 'Pause')}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <form
        className="space-y-3 border-t pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          void change({ action: 'add', ...form }).then((added) => {
            if (added) setForm({});
          });
        }}
      >
        {FIELDS.map(([name, key, label]) => (
          <label key={name} className="block text-sm">
            {t(key, label)}
            <input
              required
              autoComplete="off"
              list={name === 'railCode' ? 'rail-codes' : undefined}
              className={inputClass}
              value={form[name] ?? ''}
              onChange={(event) =>
                setForm({ ...form, [name]: event.target.value })
              }
            />
          </label>
        ))}
        <datalist id="rail-codes">
          {railCodes.map((railCode) => (
            <option key={railCode} value={railCode} />
          ))}
        </datalist>
        <Button type="submit" disabled={busy || !codeReady}>
          {t('ra.add', 'Add account')}
        </Button>
      </form>
    </div>
  );
}
