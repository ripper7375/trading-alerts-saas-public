/**
 * The reseller's Wise bank account for the monthly View Bonus payout (View Bonus v2 M4), shown only
 * while the feature is on and the reseller is paid through Wise. Only the last 4 digits come back;
 * saving asks for the password (and the authenticator code when two-factor is on) and starts a
 * 72-hour payout hold.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';

import WiseRecipientForm from '@/components/affiliate/wise-recipient-form';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

const ENDPOINTS = {
  requirements: '/api/reseller/wise-recipient/requirements',
  refresh: '/api/reseller/wise-recipient/requirements/refresh',
  stepUp: '/api/reseller/payout-step-up',
  save: '/api/reseller/wise-recipient',
};

interface Recipient {
  accountHolderName: string;
  targetCurrency: string;
  accountTail: string | null;
  status: string;
  payoutHoldUntil: string | null;
}

export function WisePayoutCard(): React.ReactElement {
  const { t, formatDateTime } = useLocale();
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setFailed(false);
    try {
      const response = await fetch(ENDPOINTS.save, { cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      setRecipient(
        response.status === 204 ? null : ((await response.json()) as Recipient)
      );
      setLoaded(true);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-card p-5"
      data-testid="reseller-wise-card"
    >
      <h2 className="text-lg font-semibold text-foreground">
        {t('reseller.wise.title', 'Wise bank account')}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t(
          'reseller.wise.description',
          'Your approved View Bonuses are paid to this account once a month, by the 10th. We keep only the last 4 digits of the account number.'
        )}
      </p>
      <p className="text-sm text-muted-foreground">
        {t(
          'reseller.wise.hold_notice',
          'For your security, payouts to new or changed bank details are held for 72 hours.'
        )}
      </p>

      {failed ? (
        <div className="space-y-2" role="alert">
          <p className="text-sm text-destructive">
            {t(
              'reseller.wise.load_error',
              'Your bank details could not be loaded. Please try again.'
            )}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void load()}
          >
            {t('reseller.retry', 'Try again')}
          </Button>
        </div>
      ) : null}

      {loaded && !recipient ? (
        <p className="text-sm text-foreground">
          {t('reseller.wise.none', 'No bank account added yet.')}
        </p>
      ) : null}

      {recipient ? (
        <div className="space-y-1">
          <p className="text-sm text-foreground">
            {t(
              'reseller.wise.current',
              '{name}, {currency}, account ending {tail}'
            )
              .replace('{name}', recipient.accountHolderName)
              .replace('{currency}', recipient.targetCurrency)
              .replace('{tail}', recipient.accountTail ?? '----')}
          </p>
          {recipient.payoutHoldUntil ? (
            <p role="status" className="text-sm text-amber-700">
              {t(
                'reseller.wise.held_until',
                'These details are new. Payouts to them can start after {date}.'
              ).replace('{date}', formatDateTime(recipient.payoutHoldUntil))}
            </p>
          ) : null}
          {recipient.status !== 'ACTIVE' ? (
            <p role="alert" className="text-sm text-destructive">
              {t(
                'reseller.wise.needs_attention',
                'Wise cannot use these details. Please add them again.'
              )}
            </p>
          ) : null}
        </div>
      ) : null}

      {loaded && !editing ? (
        <Button type="button" size="sm" onClick={() => setEditing(true)}>
          {recipient
            ? t('reseller.wise.change', 'Change bank account')
            : t('reseller.wise.add', 'Add bank account')}
        </Button>
      ) : null}

      {editing ? (
        <div className="space-y-2">
          <WiseRecipientForm
            endpoints={ENDPOINTS}
            onSubmitted={() => {
              setEditing(false);
              void load();
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setEditing(false)}
          >
            {t('reseller.wise.cancel', 'Cancel')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
