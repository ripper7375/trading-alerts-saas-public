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
import { BlockListFields, useBlockList } from './block-list';

type DialogName =
  | 'unban'
  | 'keep'
  | 'terminate'
  | 'undo'
  | 'note'
  | 'pause'
  | 'resume';

interface DialogProps {
  detail: BanCaseDetail;
  url: string;
  onClose: () => void;
  onSettled: (notice: ActionNotice) => void;
}

/** Whether a required text is long enough to send. */
export const enough = (text: string): boolean =>
  text.trim().length >= BAN_TEXT_MIN;

/** A refusal the admin can put right in the dialog; anything else closes it and reloads. */
function staysOpen(reply: Extract<BanReply, { ok: false }>): boolean {
  return (
    reply.status === 400 ||
    reply.status === 429 ||
    reply.code === 'STEP_UP_REQUIRED' ||
    reply.code === 'STEP_UP_UNAVAILABLE'
  );
}

/** Sends a dialog's action; the sign-up guard's lists use it too (UB-5c). */
export function useSubmit({
  onClose,
  onSettled,
}: Pick<DialogProps, 'onClose' | 'onSettled'>) {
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
      description={`The account can sign in again, and an affiliate or reseller status this ban changed is restored. Sign-in may take up to 30 seconds.${
        detail.billing?.paused ? ' Billing this case paused resumes.' : ''
      }`}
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

/** The appeal was read and the ban stays (order UB-4, K4). */
function KeepSuspendedDialog(props: DialogProps): React.ReactElement {
  const { detail, url, onClose } = props;
  const [note, setNote] = useState('');
  const { busy, error, submit } = useSubmit(props);
  const text = note.trim();

  return (
    <ActionDialog
      title={`Keep ${detail.case.ref} suspended`}
      description="The appeal is marked as answered and the account stays banned. A case takes one appeal, so the person cannot send another. The note goes into the audit trail."
      submitLabel="Keep suspended"
      ready
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() =>
        void submit(
          `${url}/keep-suspended`,
          {
            expectedVersion: detail.case.version,
            ...(text ? { note: text } : {}),
          },
          'Done.'
        )
      }
    >
      <TextField
        label="Note (optional)"
        value={note}
        onChange={setNote}
        maxLength={BAN_NOTE_MAX}
      />
    </ActionDialog>
  );
}

/** A Stripe subscription that would go on charging. */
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
  'What is ticked below is kept to recognise a new sign-up by the same person.',
  'It can be undone for a limited time only.',
];

/** What terminate does about money, in words (order UB-3e). */
function billingEffects(detail: BanCaseDetail): string[] {
  if (detail.terminateBilling === 'none') {
    return ['Nothing renews in Stripe for this account. No refund is made.'];
  }
  if (detail.terminateBilling === 'by_hand') {
    return [
      'The subscription is not changed: cancel it in the Stripe Dashboard.',
    ];
  }
  const effects = [
    'The subscription stops renewing now and is cancelled when the undo window ends. No refund is made.',
  ];
  const renewsAt = detail.subscription?.renewsAt;
  if (renewsAt && new Date(renewsAt).getTime() - Date.now() < 86_400_000) {
    effects.push(
      'The paid period ends within 24 hours: Stripe can end the subscription inside the undo window, and undo cannot bring it back.'
    );
  }
  return effects;
}

function TerminateDialog(props: DialogProps): React.ReactElement {
  const { detail, url, onClose } = props;
  const { ref, version, terminationRequestedBy } = detail.case;
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [billing, setBilling] = useState(false);
  const { busy, error, submit } = useSubmit(props);
  const blockList = useBlockList(url);
  const typedId = useId();
  const phrase = `TERMINATE ${ref}`;
  // The tick stays where the service cannot do it (K4).
  const subscriptionId =
    detail.terminateBilling === 'by_hand' ? liveStripeId(detail) : null;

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
        (!subscriptionId || billing) &&
        blockList.candidates !== null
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
            // Left out when empty: a service from before the block list refuses the field.
            ...(blockList.ticked.length ? { block: blockList.ticked } : {}),
          },
          'Done.',
          code
        );
      }}
    >
      <ul className="list-disc space-y-1 pl-5">
        {[...TERMINATE_EFFECTS, ...billingEffects(detail)].map((effect) => (
          <li key={effect}>{effect}</li>
        ))}
      </ul>
      <BlockListFields list={blockList} />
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
      description="The account goes back to banned, not to active: unban it separately if the ban was wrong. An affiliate status, a pending deletion and a renewal that terminate changed are restored."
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

const BILLING_DIALOGS = {
  pause: {
    title: 'Pause billing',
    description:
      'Stripe stops collecting payment until you resume or unban. Invoices made meanwhile are kept as drafts and are not charged. The paid period goes on.',
  },
  resume: {
    title: 'Resume billing',
    description:
      'Stripe collects again from the next renewal. Drafts made while paused stay as drafts: decide on them in the Stripe Dashboard.',
  },
} as const;

function BillingDialog({
  action,
  ...props
}: DialogProps & {
  action: keyof typeof BILLING_DIALOGS;
}): React.ReactElement {
  const { detail, url, onClose } = props;
  const [reason, setReason] = useState('');
  const { busy, error, submit } = useSubmit(props);
  const { title, description } = BILLING_DIALOGS[action];

  return (
    <ActionDialog
      title={`${title} of ${detail.case.ref}`}
      description={description}
      submitLabel={title}
      ready={enough(reason)}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() =>
        void submit(
          `${url}/billing-${action}`,
          { expectedVersion: detail.case.version, reason: reason.trim() },
          'Done.'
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

const PauseDialog = (props: DialogProps): React.ReactElement => (
  <BillingDialog {...props} action="pause" />
);
const ResumeDialog = (props: DialogProps): React.ReactElement => (
  <BillingDialog {...props} action="resume" />
);

const DIALOGS: Record<DialogName, (props: DialogProps) => React.ReactElement> =
  {
    unban: UnbanDialog,
    keep: KeepSuspendedDialog,
    terminate: TerminateDialog,
    undo: UndoDialog,
    note: NoteDialog,
    pause: PauseDialog,
    resume: ResumeDialog,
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
        detail.appeal?.status === 'PENDING' &&
        button('keep', 'Keep suspended')}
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
      {open &&
        liveStripeId(detail) &&
        (detail.billing?.paused
          ? button('resume', 'Resume billing')
          : button('pause', 'Pause billing'))}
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
