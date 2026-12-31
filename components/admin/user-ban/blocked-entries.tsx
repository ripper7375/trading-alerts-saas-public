'use client';

/**
 * The "Block list" tab (design §11.2, order UB-5c): the entries in force, by the case that made
 * them, and "Remove" for one wrong entry. An entry says what kind it is, never its value.
 */

import type { TerminateBlockKind } from '@trading-alerts/types/user-ban';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  BAN_REASON_MAX,
  type BanBlockList,
  type BanSearchQuery,
} from '@/lib/admin/user-ban/types';
import { useLocale } from '@/lib/context/locale-context';

import type { ActionNotice } from './action-client';
import { ActionDialog, CodeField, TextField } from './action-dialog';
import { BLOCK_KIND_LABELS } from './block-list';
import { enough, useSubmit } from './case-actions';
import {
  GuardNotice,
  GuardPager,
  GuardSearch,
  useGuardList,
} from './guard-list';
import { BanTabs } from './tabs';

const API = '/api/admin/user-ban/blocklist';

const kindName = (kind: string): string =>
  BLOCK_KIND_LABELS[kind as TerminateBlockKind] ?? kind;

interface Removal {
  id: string;
  kind: string;
  caseRef: string | null;
}

function RemoveDialog({
  removal,
  onClose,
  onSettled,
}: {
  removal: Removal;
  onClose: () => void;
  onSettled: (notice: ActionNotice) => void;
}): React.ReactElement {
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const { busy, error, submit } = useSubmit({ onClose, onSettled });

  return (
    <ActionDialog
      title={`Remove an entry of ${removal.caseRef ?? 'an unknown case'}`}
      description={`“${kindName(removal.kind)}” no longer stops new sign-ups. The other entries of the case stay.`}
      submitLabel="Remove entry"
      destructive
      ready={enough(reason) && code.length === 6}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        // A code works once, whatever happens next.
        setCode('');
        void submit(
          `${API}/${removal.id}/remove`,
          { reason: reason.trim() },
          'Done.',
          code
        );
      }}
    >
      <TextField
        label="Reason"
        value={reason}
        onChange={setReason}
        maxLength={BAN_REASON_MAX}
      />
      <CodeField value={code} onChange={setCode} />
    </ActionDialog>
  );
}

export function BlockedEntries({
  query,
}: {
  query: BanSearchQuery;
}): React.ReactElement {
  const { formatDateTime } = useLocale();
  const { loading, list, notice, settled } = useGuardList<BanBlockList>(
    API,
    query
  );
  const [removal, setRemoval] = useState<Removal | null>(null);

  return (
    <div className="space-y-4">
      <BanTabs current="blocklist" />
      <GuardSearch
        tab="blocklist"
        query={query}
        label="Search by case"
        placeholder="BC-XXXXXX"
      />
      <GuardNotice notice={notice} />

      {loading ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Loading…
        </p>
      ) : !list ? (
        <p role="alert" className="py-6 text-center text-sm text-red-600">
          The block list could not be loaded. Reload the page to try again.
        </p>
      ) : list.cases.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Nothing is blocked here.
        </p>
      ) : (
        list.cases.map((blocked, position) => (
          <Card
            key={blocked.caseRef ?? position}
            className="border-border bg-card"
          >
            <CardContent className="space-y-2 overflow-x-auto p-4 text-sm">
              <h2 className="font-mono font-semibold">
                {blocked.caseRef ? (
                  <Link
                    href={`/admin/user-ban/${blocked.caseRef}`}
                    className="underline"
                  >
                    {blocked.caseRef}
                  </Link>
                ) : (
                  'Unknown case'
                )}
              </h2>
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="pb-2 pr-4">Kind</th>
                    <th className="pb-2 pr-4">Added</th>
                    <th className="pb-2 pr-4">Ends</th>
                    <th className="pb-2 pr-4">Shared (counts half)</th>
                    <th className="pb-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {blocked.entries.map((entry) => (
                    <tr key={entry.id} className="border-b border-border">
                      <td className="py-2 pr-4">{kindName(entry.kind)}</td>
                      <td className="whitespace-nowrap py-2 pr-4">
                        {formatDateTime(entry.createdAt)}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-4">
                        {entry.expiresAt
                          ? formatDateTime(entry.expiresAt)
                          : 'No end'}
                      </td>
                      <td className="py-2 pr-4">
                        {entry.shared ? 'Yes' : 'No'}
                      </td>
                      <td className="py-2 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`Remove ${kindName(entry.kind)} of ${blocked.caseRef ?? 'an unknown case'}`}
                          onClick={() =>
                            setRemoval({
                              id: entry.id,
                              kind: entry.kind,
                              caseRef: blocked.caseRef,
                            })
                          }
                        >
                          Remove
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ))
      )}

      <GuardPager tab="blocklist" query={query} list={list} noun="cases" />
      {removal && (
        <RemoveDialog
          removal={removal}
          onClose={() => setRemoval(null)}
          onSettled={settled}
        />
      )}
    </div>
  );
}
