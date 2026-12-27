'use client';

/**
 * Ban an account by hand (design §11.4): find it by name or e-mail, say why, ban it. Accounts
 * operation-service would refuse are shown with the reason and cannot be chosen.
 */

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  BAN_REASON_MAX,
  BAN_SEARCH_MIN,
  BAN_TEXT_MIN,
  type BanBlock,
  type BanCandidate,
} from '@/lib/admin/user-ban/types';

import { UNKNOWN_OUTCOME, postBan } from './action-client';
import { TextField } from './action-dialog';
import { BAN_CHANGED_EVENT } from './nav-badge';

const BLOCKED: Record<NonNullable<BanBlock>, string> = {
  ADMIN: 'Administrator accounts cannot be banned.',
  PARTNER:
    'An affiliate or reseller account cannot be banned yet: a ban does not hold their money.',
  BANNED: 'Already banned.',
  TERMINATED: 'Already terminated.',
};

function ManualBanForm({
  onClose,
  inFlight,
}: {
  onClose: () => void;
  /** Set while the ban is being sent: the dialog must stay to show the answer. */
  inFlight: React.MutableRefObject<boolean>;
}): React.ReactElement {
  const router = useRouter();
  const [term, setTerm] = useState('');
  const [users, setUsers] = useState<BanCandidate[] | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search(): Promise<void> {
    const q = term.trim();
    if (q.length < BAN_SEARCH_MIN) return;
    setError(null);
    setUserId(null);
    setUsers(null);
    try {
      const response = await fetch(
        `/api/admin/user-ban/manual-ban?${new URLSearchParams({ q })}`,
        { cache: 'no-store' }
      );
      if (!response.ok) throw new Error('search refused');
      setUsers(((await response.json()) as { users: BanCandidate[] }).users);
    } catch {
      setError('The search failed. Try again.');
    }
  }

  async function ban(): Promise<void> {
    setBusy(true);
    inFlight.current = true;
    setError(null);
    const reply = await postBan('/api/admin/user-ban/manual-ban', {
      userId,
      reason: reason.trim(),
    });
    setBusy(false);
    inFlight.current = false;
    // The lists and the badge reload, whatever the answer was.
    window.dispatchEvent(new Event(BAN_CHANGED_EVENT));
    if (reply.ok && reply.body.caseRef) {
      onClose();
      router.push(`/admin/user-ban/${reply.body.caseRef}`);
      return;
    }
    if (reply.ok) {
      setError('This account is already banned, and no case was found for it.');
      return;
    }
    // With no clear answer the choice is dropped: a second ban is never one click away.
    if (reply.message === UNKNOWN_OUTCOME) {
      setUsers(null);
      setUserId(null);
    }
    setError(reply.message);
  }

  const ready = userId !== null && reason.trim().length >= BAN_TEXT_MIN;

  return (
    <div className="space-y-3 text-sm">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <Input
          aria-label="Search by name or e-mail"
          placeholder="Name or e-mail"
          maxLength={100}
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
        <Button type="submit" variant="outline" disabled={busy}>
          Search
        </Button>
      </form>

      {users && users.length === 0 && <p>No account matches.</p>}
      {users && users.length > 0 && (
        <ul className="max-h-56 space-y-1 overflow-auto">
          {users.map((user) => (
            <li key={user.id} className="rounded-md border border-border p-2">
              <label className="flex items-start gap-2">
                <input
                  type="radio"
                  name="ban-user"
                  className="mt-1"
                  disabled={user.blocked !== null || busy}
                  checked={userId === user.id}
                  onChange={() => setUserId(user.id)}
                />
                <span className="break-all">
                  {user.email}
                  <span className="block text-muted-foreground">
                    {user.name ?? '—'} · {user.tier}
                  </span>
                  {user.blocked && (
                    <span className="block text-amber-700 dark:text-amber-300">
                      {BLOCKED[user.blocked]}
                    </span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}

      <TextField
        label="Reason"
        value={reason}
        onChange={setReason}
        maxLength={BAN_REASON_MAX}
      />
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={!ready || busy}
          onClick={() => void ban()}
        >
          Ban account
        </Button>
      </div>
    </div>
  );
}

export function ManualBanButton(): React.ReactElement {
  const [open, setOpen] = useState(false);
  const inFlight = useRef(false);
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Manual ban
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={(next) => !inFlight.current && setOpen(next)}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Manual ban</DialogTitle>
              <DialogDescription>
                The account is refused at once and its sessions end. It can be
                unbanned from the case.
              </DialogDescription>
            </DialogHeader>
            <ManualBanForm inFlight={inFlight} onClose={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
