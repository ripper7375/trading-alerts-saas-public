'use client';

/**
 * The "Blocked signups" tab (design §11.2, order UB-5c): what the sign-up guard refused or sent to
 * review, and "Allow this signup" for a person who was stopped by mistake. The record holds no
 * identifier, so the person is found by the reference they quote.
 */

import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  BAN_REASON_MAX,
  type BanSearchQuery,
  type BanSignupList,
} from '@/lib/admin/user-ban/types';
import { useLocale } from '@/lib/context/locale-context';

import type { ActionNotice } from './action-client';
import { ActionDialog, TextField } from './action-dialog';
import { enough, useSubmit } from './case-actions';
import {
  GuardNotice,
  GuardPager,
  GuardSearch,
  useGuardList,
} from './guard-list';
import { BanTabs } from './tabs';

const API = '/api/admin/user-ban/signups';

const DECISIONS: Record<string, string> = { BLOCK: 'Block', REVIEW: 'Review' };
const PROVIDERS: Record<string, string> = {
  credentials: 'E-mail',
  google: 'Google',
  twitter: 'X',
  linkedin: 'LinkedIn',
  application: 'Application',
};
const STATUSES: Record<string, string> = {
  OPEN: 'Open',
  ALLOWED: 'Allowed',
  DISMISSED: 'Dismissed',
};

function AllowDialog({
  signupRef,
  onClose,
  onSettled,
}: {
  signupRef: string;
  onClose: () => void;
  onSettled: (notice: ActionNotice) => void;
}): React.ReactElement {
  const [reason, setReason] = useState('');
  const { busy, error, submit } = useSubmit({ onClose, onSettled });

  return (
    <ActionDialog
      title={`Allow ${signupRef}`}
      description="The person can sign up with the same e-mail address for 7 days. The same device with another address is still stopped."
      submitLabel="Allow this signup"
      ready={enough(reason)}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() =>
        void submit(
          `${API}/${signupRef}/allow`,
          { reason: reason.trim() },
          'Done.'
        )
      }
    >
      <TextField
        label="Reason"
        value={reason}
        onChange={setReason}
        maxLength={BAN_REASON_MAX}
      />
    </ActionDialog>
  );
}

export function BlockedSignups({
  query,
}: {
  query: BanSearchQuery;
}): React.ReactElement {
  const { formatDateTime } = useLocale();
  const { loading, list, notice, settled } = useGuardList<BanSignupList>(
    API,
    query
  );
  const [allowing, setAllowing] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <BanTabs current="signups" />
      <GuardSearch
        tab="signups"
        query={query}
        label="Search by reference"
        placeholder="SB-XXXXXX"
      />
      <p className="text-sm text-muted-foreground">
        While the sign-up guard is set to shadow, nothing is refused: “Block”
        means it would have been.
      </p>
      <GuardNotice notice={notice} />

      <Card className="border-border bg-card">
        <CardContent className="overflow-x-auto p-4">
          {loading ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Loading…
            </p>
          ) : !list ? (
            <p role="alert" className="py-6 text-center text-sm text-red-600">
              The sign-ups could not be loaded. Reload the page to try again.
            </p>
          ) : list.signups.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No sign-ups here.
            </p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="pb-2 pr-4">Reference</th>
                  <th className="pb-2 pr-4">Date</th>
                  <th className="pb-2 pr-4">Decision</th>
                  <th className="pb-2 pr-4">Score</th>
                  <th className="pb-2 pr-4">Method</th>
                  <th className="pb-2 pr-4">Matched case</th>
                  <th className="pb-2 pr-4">Status</th>
                  <th className="pb-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.signups.map((row) => (
                  <tr key={row.ref} className="border-b border-border">
                    <td className="py-2 pr-4 font-mono">{row.ref}</td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td className="py-2 pr-4">
                      {DECISIONS[row.decision] ?? row.decision}
                    </td>
                    <td className="py-2 pr-4">{row.score}</td>
                    <td className="py-2 pr-4">
                      {PROVIDERS[row.provider] ?? row.provider}
                    </td>
                    <td className="py-2 pr-4 font-mono">
                      <span className="flex flex-wrap gap-2">
                        {row.cases.map((ref) => (
                          <Link
                            key={ref}
                            href={`/admin/user-ban/${ref}`}
                            className="underline"
                          >
                            {ref}
                          </Link>
                        ))}
                      </span>
                    </td>
                    <td className="py-2 pr-4">
                      {STATUSES[row.status] ?? row.status}
                    </td>
                    <td className="py-2 text-right">
                      {row.canAllow && (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Allow ${row.ref}`}
                          onClick={() => setAllowing(row.ref)}
                        >
                          Allow
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <GuardPager tab="signups" query={query} list={list} noun="sign-ups" />
      {allowing && (
        <AllowDialog
          signupRef={allowing}
          onClose={() => setAllowing(null)}
          onSettled={settled}
        />
      )}
    </div>
  );
}
