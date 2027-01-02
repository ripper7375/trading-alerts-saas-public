'use client';

/**
 * The Settings tab of the User Ban console (order UB-3, section 5.4): the kill switch, the
 * detection mode (off or shadow), the decoy list (order UB-7d1), the terminate policy and the
 * user-id allow-list. Only what something reads today can be changed (K7), and each change asks for
 * a fresh authenticator code. A write is never retried.
 */

import { useCallback, useEffect, useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  BAN_REASON_MAX,
  type BanAllowlistEntry,
  type BanSettingSource,
  type BanSettings,
  type KillSwitchState,
} from '@/lib/admin/user-ban/types';
import { useLocale } from '@/lib/context/locale-context';

import {
  postBan,
  requestBanStepUp,
  type ActionNotice,
  type BanReply,
} from './action-client';
import { ActionDialog, CodeField, TextField } from './action-dialog';

const SETTINGS_URL = '/api/admin/user-ban/settings';
const SWITCH_URL = '/api/admin/user-ban/kill-switch';

/** The kill switch line decided in K6, word for word. */
const SWITCH_SCOPE =
  'Takes effect with detection (UB-6). It does not stop manual bans or lift existing bans.';

const DAY_MS = 86_400_000;
const MAX_DAYS = 30;

const TONES: Record<ActionNotice['tone'], string> = {
  ok: 'border-emerald-500/50 bg-emerald-500/10',
  warning: 'border-amber-500/50 bg-amber-500/10',
  error: 'border-red-500/50 bg-red-500/10',
};

/** A refusal the admin can put right in the dialog; anything else closes it and reloads. */
function staysOpen(reply: Extract<BanReply, { ok: false }>): boolean {
  return (
    reply.status === 400 ||
    reply.status === 429 ||
    reply.code === 'STEP_UP_REQUIRED' ||
    reply.code === 'STEP_UP_UNAVAILABLE'
  );
}

/** A dialog that trades a code for a one-use proof and then sends one write. */
function ProofDialog({
  title,
  description,
  submitLabel,
  askReason,
  url,
  method,
  body,
  onClose,
  onSettled,
}: {
  title: string;
  description: string;
  submitLabel: string;
  askReason?: boolean;
  url: string;
  method: 'POST' | 'PUT';
  body: (reason: string) => object;
  onClose: () => void;
  onSettled: (reply: BanReply) => void;
}): React.ReactElement {
  const [reason, setReason] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(current: string): Promise<void> {
    setBusy(true);
    setError(null);
    const proof = await requestBanStepUp(current);
    if (!proof.headers) {
      setError(proof.message);
      setBusy(false);
      return;
    }
    const reply = await postBan(
      url,
      body(reason.trim()),
      proof.headers,
      method
    );
    setBusy(false);
    if (!reply.ok && staysOpen(reply)) {
      setError(reply.message);
      return;
    }
    onClose();
    onSettled(reply);
  }

  return (
    <ActionDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      ready={code.length === 6 && (!askReason || reason.trim().length >= 3)}
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={() => {
        // A code works once, whatever happens next.
        setCode('');
        void submit(code);
      }}
    >
      {askReason && (
        <TextField
          label="Reason"
          value={reason}
          onChange={setReason}
          maxLength={BAN_REASON_MAX}
        />
      )}
      <CodeField value={code} onChange={setCode} />
    </ActionDialog>
  );
}

function KillSwitchCard({
  onNotice,
}: {
  onNotice: (notice: ActionNotice) => void;
}): React.ReactElement {
  const [state, setState] = useState<KillSwitchState | null>(null);
  const [asking, setAsking] = useState(false);
  const [changes, setChanges] = useState(0);

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      let next: KillSwitchState = 'unknown';
      try {
        const response = await fetch(SWITCH_URL, { cache: 'no-store' });
        const body = (await response.json()) as { state?: KillSwitchState };
        if (body.state === 'on' || body.state === 'off') next = body.state;
      } catch {
        // stays unknown
      }
      if (!stale) setState(next);
    };
    void load();
    return () => {
      stale = true;
    };
  }, [changes]);

  const turnOn = state !== 'on';
  const verb = turnOn ? 'on' : 'off';

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle className="text-base">Kill switch</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="font-medium">
          {state === null ? 'Loading…' : `Kill switch is ${state}.`}
        </p>
        <p className="text-muted-foreground">{SWITCH_SCOPE}</p>
        {state === 'unknown' && (
          <p role="alert" className="text-red-600">
            Redis is not answering, so it cannot be read or changed.
          </p>
        )}
        <Button
          variant="outline"
          disabled={state === null || state === 'unknown'}
          onClick={() => setAsking(true)}
        >
          {turnOn ? 'Turn on' : 'Turn off'}
        </Button>
      </CardContent>
      {asking && (
        <ProofDialog
          title={`Turn the kill switch ${verb}`}
          description={SWITCH_SCOPE}
          submitLabel={`Turn the kill switch ${verb}`}
          url={SWITCH_URL}
          method="POST"
          body={() => ({ on: turnOn })}
          onClose={() => setAsking(false)}
          onSettled={(reply) => {
            onNotice(
              reply.ok
                ? { tone: 'ok', text: `Kill switch turned ${verb}.` }
                : { tone: 'error', text: reply.message }
            );
            setChanges((count) => count + 1);
          }}
        />
      )}
    </Card>
  );
}

function InvalidNote({
  source,
}: {
  source: BanSettingSource;
}): React.ReactElement | null {
  if (source !== 'invalid') return null;
  return (
    <p className="text-amber-700 dark:text-amber-300">
      The stored value is invalid, so the default is in use. Saving replaces it.
    </p>
  );
}

const sameIds = (a: string[], b: string[]): boolean =>
  [...a].sort().join() === [...b].sort().join();

const listKey = (entries: BanAllowlistEntry[]): string =>
  JSON.stringify(
    entries.map((e) => [e.userId, e.reason, e.expiresAt] as const)
  );

function AllowlistCard({
  data,
  entries,
  onChange,
}: {
  data: BanSettings;
  entries: BanAllowlistEntry[];
  onChange: (entries: BanAllowlistEntry[]) => void;
}): React.ReactElement {
  const { formatDateTime } = useLocale();
  const [userId, setUserId] = useState('');
  const [why, setWhy] = useState('');
  const [days, setDays] = useState('7');
  const ids = { user: useId(), why: useId(), days: useId() };
  const count = Number(days);
  const ready =
    userId.trim().length > 0 &&
    why.trim().length >= 3 &&
    Number.isInteger(count) &&
    count >= 1 &&
    count <= MAX_DAYS;

  /** The entry as it was read, so a listed id added again keeps its account's name. */
  const storedEntry = (id: string): BanAllowlistEntry | undefined =>
    data.allowlist.entries.find((stored) => stored.userId === id);

  const add = (): void => {
    onChange([
      ...entries.filter((entry) => entry.userId !== userId.trim()),
      {
        userId: userId.trim(),
        email: storedEntry(userId.trim())?.email ?? null,
        reason: why.trim(),
        // An hour short of the limit, so a clock that runs ahead is not refused.
        expiresAt: new Date(
          Date.now() + count * DAY_MS - 3_600_000
        ).toISOString(),
        expired: false,
      },
    ]);
    setUserId('');
    setWhy('');
  };

  const others = data.allowlist.otherEntries;

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle className="text-base">Allow-list (never banned)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          An account on this list cannot be banned until its entry ends. An
          entry lasts at most {MAX_DAYS} days.
        </p>
        <InvalidNote source={data.allowlist.source} />
        {entries.length === 0 ? (
          <p className="text-muted-foreground">No accounts on the list.</p>
        ) : (
          <ul className="space-y-2">
            {entries.map((entry) => (
              <li
                key={entry.userId}
                className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border p-3"
              >
                <div className="min-w-0 space-y-1">
                  <p className="break-all font-medium">
                    {entry.email ??
                      (storedEntry(entry.userId)
                        ? 'No such account'
                        : 'Not saved yet')}
                  </p>
                  <p className="break-all font-mono text-xs">{entry.userId}</p>
                  <p className="whitespace-pre-wrap break-words">
                    {entry.reason}
                  </p>
                  <p className="text-muted-foreground">
                    {entry.expired
                      ? 'Ended: it is removed when you save.'
                      : `Until ${formatDateTime(entry.expiresAt)}`}
                  </p>
                </div>
                <Button
                  variant="outline"
                  aria-label={`Remove ${entry.email ?? entry.userId}`}
                  onClick={() =>
                    onChange(entries.filter((e) => e.userId !== entry.userId))
                  }
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        {others > 0 && (
          <p className="text-muted-foreground">
            {others === 1
              ? '1 other entry (a device or network) is kept as it is.'
              : `${others} other entries (devices or networks) are kept as they are.`}
          </p>
        )}
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label htmlFor={ids.user} className="font-medium">
              User id
            </label>
            <Input
              id={ids.user}
              value={userId}
              maxLength={64}
              onChange={(event) => setUserId(event.target.value)}
              className="w-64 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={ids.why} className="font-medium">
              Why exempt
            </label>
            <Input
              id={ids.why}
              value={why}
              maxLength={BAN_REASON_MAX}
              onChange={(event) => setWhy(event.target.value)}
              className="w-64"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={ids.days} className="font-medium">
              Days
            </label>
            <Input
              id={ids.days}
              type="number"
              min={1}
              max={MAX_DAYS}
              value={days}
              onChange={(event) => setDays(event.target.value)}
              className="w-24"
            />
          </div>
          <Button variant="outline" disabled={!ready} onClick={add}>
            Add
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function SettingsForm({
  data,
  onSaved,
}: {
  data: BanSettings;
  onSaved: (reply: BanReply) => void;
}): React.ReactElement {
  const [approvals, setApprovals] = useState(
    String(data.requiredApprovals.value)
  );
  const [admins, setAdmins] = useState<string[]>(data.allowedAdminIds.value);
  const [hours, setHours] = useState(String(data.undoHours.value));
  const [entries, setEntries] = useState(data.allowlist.entries);
  const [alertHours, setAlertHours] = useState(
    String(data.renewalAlertHours.value)
  );
  // Anything but the automatic choice leaves billing to a person.
  const storedChoice =
    data.billingOnTerminate.value === 'cancel_after_undo_window'
      ? 'cancel_after_undo_window'
      : 'flag_only';
  const [billingChoice, setBillingChoice] = useState<string>(storedChoice);
  const [capture, setCapture] = useState(data.identityCapture.value);
  const [guard, setGuard] = useState<string>(data.signupGuard.value);
  const [mode, setMode] = useState<string>(data.mode.value);
  const [decoys, setDecoys] = useState(data.decoyPaths.value.join('\n'));
  const [asking, setAsking] = useState(false);
  const ids = {
    approvals: useId(),
    hours: useId(),
    alertHours: useId(),
    billing: useId(),
    guard: useId(),
  };

  // Only what differs from what was read is sent, and any setting whose stored row is invalid: the
  // form shows the default for it, and a save writes it.
  const changes: Record<string, unknown> = {};
  if (
    data.requiredApprovals.source === 'invalid' ||
    Number(approvals) !== data.requiredApprovals.value
  ) {
    changes['requiredApprovals'] = Number(approvals);
  }
  if (
    data.allowedAdminIds.source === 'invalid' ||
    !sameIds(admins, data.allowedAdminIds.value)
  ) {
    changes['allowedAdminIds'] = admins;
  }
  if (
    hours !== '' &&
    (data.undoHours.source === 'invalid' ||
      Number(hours) !== data.undoHours.value)
  ) {
    changes['undoHours'] = Number(hours);
  }
  if (
    data.allowlist.source === 'invalid' ||
    listKey(entries) !== listKey(data.allowlist.entries)
  ) {
    changes['allowlist'] = entries
      .filter((entry) => !entry.expired)
      .map(({ userId, reason, expiresAt }) => ({ userId, reason, expiresAt }));
  }

  if (
    alertHours !== '' &&
    (data.renewalAlertHours.source === 'invalid' ||
      Number(alertHours) !== data.renewalAlertHours.value)
  ) {
    changes['renewalAlertHours'] = Number(alertHours);
  }
  if (
    data.billingOnTerminate.source === 'invalid' ||
    billingChoice !== storedChoice
  ) {
    changes['billingOnTerminate'] = billingChoice;
  }
  if (
    data.identityCapture.source === 'invalid' ||
    capture !== data.identityCapture.value
  ) {
    changes['identityCapture'] = capture;
  }
  if (
    data.signupGuard.source === 'invalid' ||
    guard !== data.signupGuard.value
  ) {
    changes['signupGuard'] = guard;
  }
  if (data.mode.source === 'invalid' || mode !== data.mode.value) {
    changes['mode'] = mode;
  }
  const paths = decoys
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (
    data.decoyPaths.source === 'invalid' ||
    paths.join('\n') !== data.decoyPaths.value.join('\n')
  ) {
    changes['decoyPaths'] = paths;
  }

  const eligible = data.admins.filter(
    (admin) =>
      admin.twoFactorEnabled &&
      (admins.length === 0 || admins.includes(admin.id))
  ).length;
  // Named on the list but no longer an administrator: shown so it can be taken off.
  const unknown = admins.filter(
    (id) => !data.admins.some((admin) => admin.id === id)
  );

  const toggle = (id: string, on: boolean): void =>
    setAdmins(on ? [...admins, id] : admins.filter((other) => other !== id));

  return (
    <>
      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Detection mode</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <select
            aria-label="Detection mode"
            value={mode}
            onChange={(event) => setMode(event.target.value)}
            className="block rounded-md border border-border bg-background px-3 py-2"
          >
            <option value="off">Off</option>
            <option value="shadow">Shadow: record only</option>
            {/* A mode set outside this page is shown, and cannot be chosen here. */}
            {data.mode.value !== 'off' && data.mode.value !== 'shadow' && (
              <option value={data.mode.value} disabled>
                {data.mode.value}
              </option>
            )}
          </select>
          <p className="text-muted-foreground">
            In shadow, security events of signed-in accounts are recorded and
            scored, and the Watchlist tab shows them. Nothing is enforced: no
            account is refused or banned. Turn it on after the privacy text is
            published.
          </p>
          <InvalidNote source={data.mode.source} />
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Decoy paths</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <Textarea
            aria-label="Decoy paths"
            value={decoys}
            rows={5}
            spellCheck={false}
            onChange={(event) => setDecoys(event.target.value)}
            className="font-mono"
          />
          <p className="text-muted-foreground">
            One path per line, each under /api/. Use only addresses this site
            does not have and never asks for.
          </p>
          <InvalidNote source={data.decoyPaths.source} />
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">
            Sign-up and sign-in record
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={capture}
              onChange={(event) => setCapture(event.target.checked)}
            />
            <span>Record the browser used at sign-up and sign-in</span>
          </label>
          <p className="text-muted-foreground">
            The sign-up and sign-in pages then set a cookie. Identifiers are
            stored only as one-way digests. Turn it on after the privacy text is
            published.
          </p>
          <InvalidNote source={data.identityCapture.source} />
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Re-registration</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <label htmlFor={ids.guard} className="font-medium">
            Sign-up guard
          </label>
          <select
            id={ids.guard}
            value={guard}
            onChange={(event) => setGuard(event.target.value)}
            className="block rounded-md border border-border bg-background px-3 py-2"
          >
            <option value="off">Off</option>
            <option value="shadow">Shadow: record only</option>
            <option value="enforce">Enforce: refuse</option>
          </select>
          <p className="text-muted-foreground">
            A new sign-up that matches a terminated account is recorded in
            shadow and refused in enforce. There is no screen yet to let a
            wrongly refused person in.
          </p>
          <InvalidNote source={data.signupGuard.source} />
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Permanent termination</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="space-y-1">
            <label htmlFor={ids.approvals} className="font-medium">
              Approvals needed
            </label>
            <select
              id={ids.approvals}
              value={approvals}
              onChange={(event) => setApprovals(event.target.value)}
              className="block rounded-md border border-border bg-background px-3 py-2"
            >
              <option value="1">1</option>
              <option value="2">2</option>
            </select>
            <InvalidNote source={data.requiredApprovals.source} />
            {approvals === '2' && eligible < 2 && (
              <p role="status" className="text-amber-700 dark:text-amber-300">
                Two approvals are set, but fewer than two administrators can
                approve, so the rule is ignored.
              </p>
            )}
          </div>

          <fieldset className="space-y-2">
            <legend className="font-medium">
              Administrators who may request or approve
            </legend>
            <p className="text-muted-foreground">
              None ticked means every administrator. Anyone may still undo.
            </p>
            {data.admins.map((admin) => (
              <label key={admin.id} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={admins.includes(admin.id)}
                  onChange={(event) => toggle(admin.id, event.target.checked)}
                />
                <span className="break-all">
                  {admin.name ?? 'No name'} ({admin.email})
                  {admin.id === data.currentAdminId && ' (you)'}
                  {!admin.twoFactorEnabled && ' (no two-factor sign-in)'}
                </span>
              </label>
            ))}
            {unknown.map((id) => (
              <label key={id} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked
                  onChange={() => toggle(id, false)}
                />
                <span className="break-all">
                  {id} (not an active administrator)
                </span>
              </label>
            ))}
            <InvalidNote source={data.allowedAdminIds.source} />
          </fieldset>

          <div className="space-y-1">
            <label htmlFor={ids.hours} className="font-medium">
              Undo window (hours)
            </label>
            <Input
              id={ids.hours}
              type="number"
              min={1}
              max={168}
              value={hours}
              onChange={(event) => setHours(event.target.value)}
              className="w-32"
            />
            <InvalidNote source={data.undoHours.source} />
          </div>
        </CardContent>
      </Card>

      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Stripe billing</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="space-y-1">
            <label htmlFor={ids.billing} className="font-medium">
              Subscription of a terminated account
            </label>
            <select
              id={ids.billing}
              value={billingChoice}
              onChange={(event) => setBillingChoice(event.target.value)}
              className="block rounded-md border border-border bg-background px-3 py-2"
            >
              <option value="cancel_after_undo_window">
                Stop renewal, cancel after the undo window
              </option>
              <option value="flag_only">Leave it to an administrator</option>
            </select>
            <InvalidNote source={data.billingOnTerminate.source} />
          </div>
          <div className="space-y-1">
            <label htmlFor={ids.alertHours} className="font-medium">
              Alert before a renewal (hours)
            </label>
            <p className="text-muted-foreground">
              Administrators hear of an undecided case this long before its
              subscription renews.
            </p>
            <Input
              id={ids.alertHours}
              type="number"
              min={1}
              max={720}
              value={alertHours}
              onChange={(event) => setAlertHours(event.target.value)}
              className="w-32"
            />
            <InvalidNote source={data.renewalAlertHours.source} />
          </div>
        </CardContent>
      </Card>

      <AllowlistCard data={data} entries={entries} onChange={setEntries} />

      <Button
        disabled={Object.keys(changes).length === 0}
        onClick={() => setAsking(true)}
      >
        Save changes
      </Button>
      {asking && (
        <ProofDialog
          title="Save settings"
          description="The changes apply at once."
          submitLabel="Save settings"
          askReason
          url={SETTINGS_URL}
          method="PUT"
          body={(reason) => ({
            ...changes,
            reason,
            expectedVersion: data.version,
          })}
          onClose={() => setAsking(false)}
          onSettled={onSaved}
        />
      )}
    </>
  );
}

export function BanSettingsPanel(): React.ReactElement {
  const [loaded, setLoaded] = useState<{
    data: BanSettings | null;
    number: number;
  } | null>(null);
  const [changes, setChanges] = useState(0);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  useEffect(() => {
    let stale = false;
    const load = async (): Promise<void> => {
      let data: BanSettings | null = null;
      try {
        const response = await fetch(SETTINGS_URL, { cache: 'no-store' });
        if (response.ok) data = (await response.json()) as BanSettings;
      } catch {
        // shown as "could not be loaded"
      }
      if (!stale) {
        setLoaded((before) => ({ data, number: (before?.number ?? 0) + 1 }));
      }
    };
    void load();
    return () => {
      stale = true;
    };
  }, [changes]);

  const saved = useCallback((reply: BanReply): void => {
    setNotice(
      reply.ok
        ? { tone: 'ok', text: 'Settings saved.' }
        : { tone: 'error', text: reply.message }
    );
    setChanges((count) => count + 1);
  }, []);

  return (
    <div className="space-y-4">
      {notice && (
        <p
          role="status"
          className={`rounded-lg border p-3 text-sm ${TONES[notice.tone]}`}
        >
          {notice.text}
        </p>
      )}
      <KillSwitchCard onNotice={setNotice} />
      {!loaded ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !loaded.data ? (
        <p role="alert" className="text-sm text-red-600">
          The settings could not be loaded.
        </p>
      ) : (
        // A new read starts the form again from what is stored.
        <SettingsForm key={loaded.number} data={loaded.data} onSaved={saved} />
      )}
    </div>
  );
}
