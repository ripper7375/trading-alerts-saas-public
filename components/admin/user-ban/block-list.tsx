'use client';

/**
 * What a termination keeps to block new sign-ups (design §12.5, order UB-5b). operation-service
 * names what the account has and how many other accounts use each; the admin ticks kinds only.
 */

import type { TerminateBlockKind } from '@trading-alerts/types/user-ban';
import { useEffect, useState } from 'react';

import type { BanBlockCandidate } from '@/lib/admin/user-ban/types';

/** What each kind of entry is called; the Block list tab uses the same words. */
export const BLOCK_KIND_LABELS: Record<TerminateBlockKind, string> = {
  DEVICE_ID: 'Browser cookie',
  DEVICE_FP: 'Device fingerprint and operating system',
  EMAIL: 'E-mail address',
  OAUTH_SUBJECT: 'Social sign-in account',
  IP: 'IP address (ends after 12 months)',
};

export interface BlockList {
  /** Null while loading. Empty also when it could not be loaded. */
  candidates: BanBlockCandidate[] | null;
  failed: boolean;
  ticked: TerminateBlockKind[];
  toggle: (kind: TerminateBlockKind, on: boolean) => void;
}

export function useBlockList(url: string): BlockList {
  const [candidates, setCandidates] = useState<BanBlockCandidate[] | null>(
    null
  );
  const [failed, setFailed] = useState(false);
  const [ticked, setTicked] = useState<TerminateBlockKind[]>([]);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const response = await fetch(`${url}/block-candidates`);
        if (!response.ok) throw new Error('not loaded');
        const body = (await response.json()) as {
          candidates?: BanBlockCandidate[];
        };
        if (!Array.isArray(body.candidates)) throw new Error('not loaded');
        if (!current) return;
        setCandidates(body.candidates);
        setTicked(
          body.candidates.filter((c) => c.suggested).map((c) => c.kind)
        );
      } catch {
        if (!current) return;
        setCandidates([]);
        setFailed(true);
      }
    })();
    return () => {
      current = false;
    };
  }, [url]);

  return {
    candidates,
    failed,
    ticked,
    // Kept in the order of the list, whatever the order of the clicks.
    toggle: (kind, on) =>
      setTicked((previous) =>
        (candidates ?? [])
          .map((candidate) => candidate.kind)
          .filter((other) => (other === kind ? on : previous.includes(other)))
      ),
  };
}

function seenWith(others: number): string {
  if (others === 0) return 'no other active account';
  return others === 1
    ? '1 other active account'
    : `${others} other active accounts`;
}

export function BlockListFields({
  list,
}: {
  list: BlockList;
}): React.ReactElement {
  const { candidates, failed, ticked, toggle } = list;
  return (
    <fieldset className="space-y-2 rounded-lg border border-border p-3">
      <legend className="px-1 font-medium">Block new sign-ups that use</legend>
      {candidates === null && <p className="text-muted-foreground">Loading…</p>}
      {failed && (
        <p className="text-amber-700 dark:text-amber-300">
          The list could not be loaded, so nothing will be blocked. Close and
          open this dialog to try again.
        </p>
      )}
      {candidates?.map(({ kind, others }) => (
        <label key={kind} className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={ticked.includes(kind)}
            onChange={(event) => toggle(kind, event.target.checked)}
          />
          <span>
            {BLOCK_KIND_LABELS[kind]}
            <span className="block text-muted-foreground">
              Seen on {seenWith(others)} in the last 90 days
              {others >= 2 ? ': it counts half' : ''}
            </span>
          </span>
        </label>
      ))}
      {candidates !== null && candidates.length > 0 && (
        <p className="text-muted-foreground">
          A sign-up is refused only while the sign-up guard is set to enforce
          (Settings tab). With two approvals, the approving administrator’s
          ticks are the ones applied.
        </p>
      )}
    </fieldset>
  );
}
