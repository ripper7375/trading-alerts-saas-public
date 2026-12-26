'use client';

/**
 * The unpaid-code ceiling of a reseller: the contract's figure, any raise, and the record behind a
 * decision to raise it. Unmet checks are shown, not enforced: the admin decides.
 */

import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

import { adminApi } from '../../_lib/api';
import type { TrustedDto } from '../../_lib/types';
import { ErrorLine, Field } from '../../_lib/ui';

interface Props {
  resellerId: string;
  /** `maxUnpaidCodes` of the active contract; null without one. */
  contractCap: number | null;
  raised: number | null;
  trusted: TrustedDto;
  reload: () => Promise<void>;
}

export function CeilingCard({
  resellerId,
  contractCap,
  raised,
  trusted,
  reload,
}: Props): React.ReactElement {
  const [cap, setCap] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (value: number | null): Promise<void> => {
    setBusy(true);
    setError(null);
    const r = await adminApi(`/api/admin/resellers/${resellerId}`, {
      method: 'PATCH',
      json: { action: 'set_raised_cap', cap: value, reason: reason.trim() },
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setCap('');
    setReason('');
    await reload();
  };

  const onTime =
    trusted.onTimePct === null
      ? 'On time: fewer than 5 claims in 90 days'
      : `On time: ${trusted.onTimePct}% (needs ${trusted.minOnTimePct ?? '-'}%)`;
  const checks: Array<[string, boolean]> = [
    ['No compliance strikes', trusted.noStrikes],
    ['Never suspended', trusted.neverSuspended],
    ['No upheld code report', trusted.noUpheldReport],
    [onTime, trusted.onTimeOk],
  ];
  if (trusted.ratingOk !== null) {
    checks.push([
      `Rating ${trusted.ratingAverage ?? '-'} from ${trusted.ratingCount} reviews (needs ${trusted.minRating ?? '-'} from ${trusted.minReviews ?? '-'})`,
      trusted.ratingOk,
    ]);
  }
  const wanted = Number(cap);
  const capValid =
    Number.isInteger(wanted) && wanted >= 1 && wanted <= (trusted.capMax ?? 0);
  const withReason = reason.trim() !== '';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Unpaid-code ceiling</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          Contract: {contractCap ?? 'no active contract'} ·{' '}
          {raised === null ? 'No raise' : `Raised to ${raised}`}
        </p>
        <ul data-testid="ceiling-checks" className="list-disc ps-5">
          {checks.map(([label, met]) => (
            <li key={label} className={met ? '' : 'text-amber-600'}>
              {label}: {met ? 'met' : 'not met'}
            </li>
          ))}
        </ul>
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label={`New ceiling (up to ${trusted.capMax ?? 0})`}
            htmlFor="ceiling-cap"
          >
            <Input
              id="ceiling-cap"
              type="number"
              min={1}
              max={trusted.capMax ?? undefined}
              value={cap}
              onChange={(e) => setCap(e.target.value)}
            />
          </Field>
          <Field label="Why" htmlFor="ceiling-reason">
            <Input
              id="ceiling-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </div>
        <ErrorLine message={error} />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={busy || !capValid || !withReason}
            onClick={() => void send(wanted)}
          >
            Save ceiling
          </Button>
          {raised !== null ? (
            <Button
              variant="outline"
              disabled={busy || !withReason}
              onClick={() => void send(null)}
            >
              Remove raise
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
