'use client';

/**
 * The actions on one case (design §11.4, order UB-3 section 5.3). Each sends the version of the
 * case on screen, so two admins cannot both decide it; the page reloads the case afterwards.
 * operation-service decides what is allowed: the buttons only follow what the page knows.
 */

import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  BAN_NOTE_MAX,
  BAN_TEXT_MIN,
  type BanCaseDetail,
} from '@/lib/admin/user-ban/types';

import {
  noticeFor,
  postBan,
  requestBanStepUp,
  type ActionNotice,
  type BanReply,
} from './action-client';
import { ActionDialog, CodeField, TextField } from './action-dialog';

type DialogName = 'unban' | 'terminate' | 'undo' | 'note';

interface DialogProps {
  detail: BanCaseDetail;
  url: string;
  onClose: () => void;
  onSettled: (notice: ActionNotice) => void;
}

const enough = (text: string): boolean => text.trim().length >= BAN_TEXT_MIN;

/** A refusal the admin can put right in the dialog; anything else closes it and reloads. */
function staysOpen(reply: Extract<BanReply, { ok: false }>): boolean {
  return (
    reply.status === 400 ||
    reply.status === 429 ||
    reply.code === 'STEP_UP_REQUIRED' ||
    reply.code === 'STEP_UP_UNAVAILABLE'
  );
}

function useSubmit({ onClose, onSettled }: DialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** `code` is asked for by terminate and undo: it is traded for a one-use proof first. */
  async function submit(
    url: string,
    body: object,
    done: string,
    code?: string
  ): Promise<void> {
    setBusy(true);
    setError(null);
    let headers: Record<string, string> = {};
    if (code !== undefined) {
      const proof = await requestBanStepUp(code);
      if (!proof.headers) {
        setError(proof.message);
        setBusy(false);
        return;
      }
      headers = proof.headers;
    }
    const reply = await postBan(url, body, headers);
    setBusy(false);
    if (!reply.ok && staysOpen(reply)) {
      setError(reply.message);
      return;
    }
    onClose();
    onSettled(
      reply.ok
        ? noticeFor(reply.body, done)
        : { tone: 'error', text: reply.message }
    );
  }

  return { busy, error, submit };
}

function UnbanDialog(props: DialogProps): React.ReactElement {
  const { detail, url, onClose } = props;
  const [reason, setReason] = useState('');
  const { busy, error, submit } = useSubmit(props);

  return (
    <ActionDialog
      title={`Unban ${detail.case.ref}`}
      description="The account can sign in again, and an affiliate or reseller status this ban changed is restored. Sign-in may take up to 30 seconds."
      submitLabel="Unban account"
      ready={enough(reason)}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() =>
        void submit(
          `${url}/unban`,
          { expectedVersion: detail.case.version, note: reason.trim() },
          'Unbanned.'
        )
      }
    >
      <TextField
        label="Reason"
        value={reason}
        onChange={setReason}
        maxLength={BAN_NOTE_MAX}
      />
    </ActionDialog>
  );
}

/** A Stripe subscription that would go on charging: terminate does not stop it (K4). */
function liveStripeId(detail: BanCaseDetail): string | null {
  const { subscription } = detail;
  if (!subscription || subscription.status === 'CANCELED') return null;
  return subscription.stripeSubscriptionId;
}

const TERMINATE_EFFECTS = [
  'The account is deactivated and its status becomes TERMINATED.',
  'All its sessions end.',
  'An affiliate profile becomes inactive.',
  'A reseller profile stays suspended: the reseller contract is ended separately.',
  'A pending account deletion is cancelled.',
  'Billing is not changed.',
  'The person can still sign up again: blocking new sign-ups is not built yet.',
  'It can be undone for a limited time only.',
];

function TerminateDialog(props: DialogProps): React.ReactElement {
  const { detail, url, onClose } = props;
  const { ref, version, terminationRequestedBy } = detail.case;
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [billing, setBilling] = useState(false);
  const { busy, error, submit } = useSubmit(props);
  const typedId = useId();
  const phrase = `TERMINATE ${ref}`;
  const subscriptionId = liveStripeId(detail);

  return (
    <ActionDialog
      title={`Terminate ${ref} permanently`}
      description={
        terminationRequestedBy
          ? 'Another administrator asked for this. Approving it terminates the account; you cannot approve your own request.'
          : 'If two approvals are required, this records a request for another administrator to approve.'
      }
      submitLabel="Terminate account"
      destructive
      ready={
        enough(reason) &&
        typed === phrase &&
        code.length === 6 &&
        (!subscriptionId || billing)
      }
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        // A code works once, whatever happens next.
        setCode('');
        void submit(
          `${url}/terminate`,
          {
            expectedVersion: version,
            reason: reason.trim(),
            confirmation: typed,
          },
          'Done.',
          code
        );
      }}
    >
      <ul className="list-disc space-y-1 pl-5">
        {TERMINATE_EFFECTS.map((effect) => (
          <li key={effect}>{effect}</li>
        ))}
      </ul>
      {subscriptionId && (
        <div className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">
          <p>
            Live Stripe subscription:{' '}
            <span className="break-all font-mono">{subscriptionId}</span>
          </p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={billing}
              onChange={(event) => setBilling(event.target.checked)}
            />
            <span>I will cancel it in Stripe</span>
          </label>
        </div>
      )}
      <TextField
        label="Reason"
        value={reason}
        onChange={setReason}
        maxLength={BAN_NOTE_MAX}
      />
      <div className="space-y-1">
        <label htmlFor={typedId} className="font-medium">
          Type {phrase} to confirm
        </label>
        <Input
          id={typedId}
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </div>
      <CodeField value={code} onChange={setCode} />
    </ActionDialog>
  );
}

function UndoDialog(props: DialogProps): React.ReactElement {
  const { detail, url, onClose } = props;
  const [code, setCode] = useState('');
  const { busy, error, submit } = useSubmit(props);

  return (
    <ActionDialog
      title={`Undo the termination of ${detail.case.ref}`}
      description="The account goes back to banned, not to active: unban it separately if the ban was wrong. An affiliate status and a pending deletion that terminate changed are restored."
      submitLabel="Undo termination"
      ready={code.length === 6}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        setCode('');
        void submit(
          `${url}/undo-terminate`,
          { expectedVersion: detail.case.version },
          'Done.',
          code
        );
      }}
    >
      <CodeField value={code} onChange={setCode} />
    </ActionDialog>
  );
}

function NoteDialog(props: DialogProps): React.ReactElement {
  const { detail, url, onClose } = props;
  const [text, setText] = useState('');
  const { busy, error, submit } = useSubmit(props);

  return (
    <ActionDialog
      title={`Add a note to ${detail.case.ref}`}
      description="The note goes into the audit trail. It cannot be changed or removed."
      submitLabel="Save note"
      ready={enough(text)}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() =>
        void submit(`${url}/note`, { text: text.trim() }, 'Note added.')
      }
    >
      <TextField
        label="Note"
        value={text}
        onChange={setText}
        maxLength={BAN_NOTE_MAX}
      />
    </ActionDialog>
  );
}

const DIALOGS: Record<DialogName, (props: DialogProps) => React.ReactElement> =
  {
    unban: UnbanDialog,
    terminate: TerminateDialog,
    undo: UndoDialog,
    note: NoteDialog,
  };

export function CaseActions({
  detail,
  disabled,
  onSettled,
}: {
  detail: BanCaseDetail;
  /** The case on screen is being reloaded. */
  disabled: boolean;
  onSettled: (notice: ActionNotice) => void;
}): React.ReactElement {
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const { case: banCase, user } = detail;
  const url = `/api/admin/user-ban/cases/${banCase.ref}`;
  const open = banCase.status === 'OPEN' || banCase.status === 'APPEALED';
  const requested = banCase.terminationRequestedBy !== null;
  const undoable =
    banCase.status === 'TERMINATED' &&
    user?.accountStatus === 'TERMINATED' &&
    banCase.undoUntil !== null &&
    new Date(banCase.undoUntil).getTime() > Date.now();
  const Open = dialog ? DIALOGS[dialog] : null;

  async function cancelRequest(): Promise<void> {
    setCancelling(true);
    const reply = await postBan(`${url}/cancel-termination`, {
      expectedVersion: banCase.version,
    });
    setCancelling(false);
    onSettled(
      reply.ok
        ? noticeFor(reply.body, 'Done.')
        : { tone: 'error', text: reply.message }
    );
  }

  const button = (
    name: DialogName,
    label: string,
    variant: 'outline' | 'destructive' = 'outline'
  ): React.ReactElement => (
    <Button
      size="sm"
      variant={variant}
      disabled={disabled}
      onClick={() => setDialog(name)}
    >
      {label}
    </Button>
  );

  return (
    <div className="flex flex-wrap gap-2">
      {open && user && button('unban', 'Unban')}
      {open &&
        user?.accountStatus === 'BANNED' &&
        button(
          'terminate',
          requested ? 'Approve termination…' : 'Terminate…',
          'destructive'
        )}
      {open && requested && (
        <Button
          size="sm"
          variant="outline"
          disabled={disabled || cancelling}
          onClick={() => void cancelRequest()}
        >
          Cancel request
        </Button>
      )}
      {undoable && button('undo', 'Undo termination…')}
      {button('note', 'Add note')}
      {Open && (
        <Open
          detail={detail}
          url={url}
          onClose={() => setDialog(null)}
          onSettled={onSettled}
        />
      )}
    </div>
  );
}
