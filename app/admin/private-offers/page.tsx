'use client';

/**
 * Admin: private monthly offer.
 *
 * Set the offer price, preview who would receive the offer, send it, and read the history.
 * The offer is a one-month PRO plan for people who cancelled the 7-day trial; it reaches them as a
 * "Privilege offer" bar on /free. Nothing here is visible to users.
 *
 * @module app/admin/private-offers/page
 */

import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface Batch {
  batchId: string;
  sent: number;
  redeemed: number;
  active: number;
  expired: number;
  priceUsd: number;
  createdAt: string;
  createdBy: string;
}

interface Overview {
  enabled: boolean;
  priceUsd: number;
  mode: 'MANUAL' | 'AUTO';
  auto: {
    days: number[];
    validDays: number;
    minValidDays: number;
    maxValidDays: number;
    nextRun: string;
  };
  validDays: { default: number; min: number; max: number };
  maxRecipients: number;
  batches: Batch[];
}

interface Preview {
  count: number;
  sample: string[];
}

type Segment = 'TRIAL_CANCELLED' | 'EMAILS';

async function readError(response: Response): Promise<string> {
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  return data.error ?? `Request failed (${response.status})`;
}

export default function AdminPrivateOffersPage(): React.ReactElement {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const [mode, setMode] = useState<'MANUAL' | 'AUTO'>('MANUAL');
  const [autoDays, setAutoDays] = useState('7');
  const [price, setPrice] = useState('20');
  const [reason, setReason] = useState('');
  const [segment, setSegment] = useState<Segment>('TRIAL_CANCELLED');
  const [emails, setEmails] = useState('');
  const [validDays, setValidDays] = useState('7');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/private-offers');
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as Overview;
      setOverview(data);
      setPrice(String(data.priceUsd));
      setMode(data.mode);
      setAutoDays(String(data.auto.validDays));
      setValidDays(String(data.validDays.default));
    } catch (error) {
      setMessage({
        ok: false,
        text: error instanceof Error ? error.message : 'Failed to load',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const emailList = (): string[] =>
    emails
      .split(/[\s,;]+/)
      .map((email) => email.trim())
      .filter((email) => email !== '');

  const savePrice = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch('/api/admin/private-offers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceUsd: Number(price),
          reason: reason || undefined,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setMessage({
        ok: true,
        text: 'Price saved. It applies to offers sent from now on.',
      });
      await load();
    } catch (error) {
      setMessage({
        ok: false,
        text: error instanceof Error ? error.message : 'Failed to save',
      });
    } finally {
      setBusy(false);
    }
  };

  const saveMode = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch('/api/admin/private-offers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, autoValidDays: Number(autoDays) }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setMessage({
        ok: true,
        text:
          mode === 'AUTO'
            ? 'Automatic sending is on. The next run is shown above.'
            : 'Manual sending is on. Nothing is sent unless you press send.',
      });
      await load();
    } catch (error) {
      setMessage({
        ok: false,
        text: error instanceof Error ? error.message : 'Failed to save',
      });
    } finally {
      setBusy(false);
    }
  };

  const post = async (
    action: 'preview' | 'send',
    extra: Record<string, unknown> = {}
  ): Promise<Response> =>
    fetch('/api/admin/private-offers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        segment,
        emails: segment === 'EMAILS' ? emailList() : undefined,
        ...extra,
      }),
    });

  const runPreview = async (): Promise<void> => {
    setBusy(true);
    setMessage(null);
    setPreview(null);
    try {
      const response = await post('preview');
      if (!response.ok) throw new Error(await readError(response));
      setPreview((await response.json()) as Preview);
    } catch (error) {
      setMessage({
        ok: false,
        text: error instanceof Error ? error.message : 'Preview failed',
      });
    } finally {
      setBusy(false);
    }
  };

  const send = async (): Promise<void> => {
    if (!preview) return;
    const confirmed = window.confirm(
      `Send the private offer to ${preview.count} user(s) at US$${overview?.priceUsd ?? ''} a month? This cannot be undone.`
    );
    if (!confirmed) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await post('send', {
        expectedCount: preview.count,
        validDays: Number(validDays),
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { sent: number };
      setMessage({ ok: true, text: `Sent to ${data.sent} user(s).` });
      setPreview(null);
      await load();
    } catch (error) {
      setMessage({
        ok: false,
        text: error instanceof Error ? error.message : 'Send failed',
      });
    } finally {
      setBusy(false);
    }
  };

  // While the schedule sends, the by-hand send to the "cancelled the trial" group is off.
  const autoBlocksSend =
    overview?.mode === 'AUTO' && segment === 'TRIAL_CANCELLED';

  if (loading) return <p className="p-6">Loading…</p>;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">Private monthly offer</h1>
        <p className="text-sm text-muted-foreground">
          A one-month PRO plan, renewing monthly until cancelled, for people who
          cancelled the 7-day trial. It reaches them as a “Privilege offer” bar
          on their workspace. It is never shown on a public page.
        </p>
      </div>

      {overview && !overview.enabled && (
        <div
          role="status"
          className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900"
        >
          The feature is switched off (<code>PRIVATE_OFFER_ENABLED</code> is not{' '}
          <code>true</code>). You can set the price, but nothing can be sent,
          shown or bought.
        </div>
      )}

      {message && (
        <div
          role={message.ok ? 'status' : 'alert'}
          className={
            message.ok
              ? 'rounded-md border border-green-500 bg-green-50 p-3 text-sm text-green-900'
              : 'rounded-md border border-red-500 bg-red-50 p-3 text-sm text-red-900'
          }
        >
          {message.text}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>How the offer is sent</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveMode} className="space-y-3">
            <fieldset className="space-y-2">
              <legend className="sr-only">Send mode</legend>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="mode"
                  className="mt-1"
                  checked={mode === 'MANUAL'}
                  onChange={() => setMode('MANUAL')}
                />
                <span>
                  <strong>Manual.</strong> Nothing is sent unless you press send
                  below.
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="radio"
                  name="mode"
                  className="mt-1"
                  checked={mode === 'AUTO'}
                  onChange={() => setMode('AUTO')}
                />
                <span>
                  <strong>Automatic.</strong> On the{' '}
                  {overview?.auto.days.join(' and ')} of every month at 12:00
                  Thailand time the system sends the offer to everyone who
                  cancelled the 7-day trial in time and has never been sent an
                  offer. Nobody is offered twice automatically.
                </span>
              </label>
            </fieldset>
            <div className="max-w-xs space-y-1">
              <Label htmlFor="auto-days">
                Automatic offer valid for (days)
              </Label>
              <Input
                id="auto-days"
                type="number"
                min={overview?.auto.minValidDays ?? 1}
                max={overview?.auto.maxValidDays ?? 14}
                value={autoDays}
                onChange={(e) => setAutoDays(e.target.value)}
              />
            </div>
            <p className="text-sm" data-testid="mode-status">
              {overview?.mode === 'AUTO' ? (
                <>
                  Automatic sending is <strong>on</strong>. Next run:{' '}
                  {new Date(overview.auto.nextRun).toLocaleString()}.
                </>
              ) : (
                <>
                  Manual sending is <strong>on</strong>; the schedule sends
                  nothing.
                </>
              )}
            </p>
            <Button type="submit" disabled={busy}>
              Save sending mode
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Offer price (USD per month)</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={savePrice} className="space-y-3">
            <div className="max-w-xs space-y-1">
              <Label htmlFor="offer-price">Price</Label>
              <Input
                id="offer-price"
                type="number"
                min="0.01"
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
            <div className="max-w-md space-y-1">
              <Label htmlFor="offer-reason">Reason (optional)</Label>
              <Input
                id="offer-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              The price is copied onto each offer when it is sent, so changing
              it never reprices an offer that is already out.
            </p>
            <Button type="submit" disabled={busy}>
              Save price
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Send the offer</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Who</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="segment"
                checked={segment === 'TRIAL_CANCELLED'}
                onChange={() => {
                  setSegment('TRIAL_CANCELLED');
                  setPreview(null);
                }}
              />
              Cancelled the 7-day trial before it ended, and never paid
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="segment"
                checked={segment === 'EMAILS'}
                onChange={() => {
                  setSegment('EMAILS');
                  setPreview(null);
                }}
              />
              These accounts only (a test or goodwill offer)
            </label>
          </fieldset>

          {segment === 'EMAILS' && (
            <div className="space-y-1">
              <Label htmlFor="offer-emails">E-mail addresses</Label>
              <textarea
                id="offer-emails"
                className="min-h-24 w-full rounded-md border p-2 text-sm"
                value={emails}
                onChange={(e) => {
                  setEmails(e.target.value);
                  setPreview(null);
                }}
                placeholder="one@example.com, two@example.com"
              />
              <p className="text-xs text-muted-foreground">
                Each account must be an active FREE account that never paid.
              </p>
            </div>
          )}

          <div className="max-w-xs space-y-1">
            <Label htmlFor="offer-days">Valid for (days)</Label>
            <Input
              id="offer-days"
              type="number"
              min={overview?.validDays.min ?? 1}
              max={overview?.validDays.max ?? 30}
              value={validDays}
              onChange={(e) => setValidDays(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => void runPreview()}
              disabled={busy}
            >
              Preview recipients
            </Button>
            {preview && preview.count > 0 && (
              <Button
                type="button"
                onClick={() => void send()}
                disabled={busy || !overview?.enabled || autoBlocksSend}
              >
                Send to {preview.count} user(s)
              </Button>
            )}
          </div>

          {autoBlocksSend && (
            <p
              role="status"
              className="rounded-md border border-amber-400 bg-amber-50 p-2 text-sm text-amber-900"
            >
              Automatic sending is on, so this group is sent to by the schedule.
              You can still preview it. To send by hand, switch to manual above,
              or send to named accounts.
            </p>
          )}

          {preview && (
            <div
              className="rounded-md border p-3 text-sm"
              data-testid="preview"
            >
              <p className="font-medium">
                {preview.count} user(s) would receive the offer now.
              </p>
              {preview.sample.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-muted-foreground">
                  {preview.sample.map((email) => (
                    <li key={email}>{email}</li>
                  ))}
                </ul>
              )}
              {preview.count === 0 && (
                <p className="mt-1 text-muted-foreground">
                  Nobody is eligible. Accounts that already hold an open offer,
                  paid before or redeemed an offer are left out.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>History</CardTitle>
        </CardHeader>
        <CardContent>
          {overview && overview.batches.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing sent yet.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-2">Sent</th>
                  <th>Price</th>
                  <th>Recipients</th>
                  <th>Open</th>
                  <th>Bought</th>
                  <th>Ended</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {overview?.batches.map((batch) => (
                  <tr key={batch.batchId} className="border-b">
                    <td className="py-2">
                      {new Date(batch.createdAt).toLocaleString()}
                    </td>
                    <td>US${batch.priceUsd}</td>
                    <td>{batch.sent}</td>
                    <td>{batch.active}</td>
                    <td>{batch.redeemed}</td>
                    <td>{batch.expired}</td>
                    <td className="max-w-[8rem] truncate">
                      {batch.createdBy === 'auto'
                        ? 'Automatic'
                        : batch.createdBy}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
