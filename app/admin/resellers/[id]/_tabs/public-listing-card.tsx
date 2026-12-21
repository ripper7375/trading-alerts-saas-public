'use client';

/**
 * Public Directory Listing card (Milestone 6d), on the Overview tab. An Admin switches the
 * reseller's entry in the public Authorized Reseller Directory on or off, edits the public brand
 * name and the public business chat handle, and sees exactly what a buyer sees. Admin pages carry
 * English text (no dictionary rows). Nothing is ever published without the reseller's consent.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { DirectoryCard } from '@/components/reseller/directory/directory-card';
import { MESSAGING_CHANNELS } from '@/lib/reseller/application-constants';
import type { PublicListingAdminView } from '@/lib/reseller/public-listing-ops';

import { adminApi, fmtDateTime } from '../../_lib/api';
import { ErrorLine, Field, selectClass } from '../../_lib/ui';

interface FormState {
  isPublished: boolean;
  displayName: string;
  publicContactChannel: string;
  publicContactHandle: string;
  consentConfirmed: boolean;
}

const EMPTY: FormState = {
  isPublished: false,
  displayName: '',
  publicContactChannel: '',
  publicContactHandle: '',
  consentConfirmed: false,
};

function formFrom(view: PublicListingAdminView): FormState {
  const listing = view.listing;
  return {
    isPublished: listing?.isPublished ?? false,
    displayName: listing?.displayName ?? '',
    publicContactChannel: listing?.publicContactChannel ?? '',
    publicContactHandle: listing?.publicContactHandle ?? '',
    consentConfirmed: false,
  };
}

export function PublicListingCard({
  resellerId,
}: {
  resellerId: string;
}): React.ReactElement {
  const base = `/api/admin/resellers/${resellerId}/public-listing`;
  const [view, setView] = useState<PublicListingAdminView | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const result = await adminApi<PublicListingAdminView>(base);
    if (result.ok && result.data) {
      setView(result.data);
      setForm(formFrom(result.data));
      setError(null);
    } else {
      setError(result.error);
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!view) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Public Directory Listing</CardTitle>
        </CardHeader>
        <CardContent>
          {error ? (
            <ErrorLine message={error} />
          ) : (
            <p className="text-sm">Loading…</p>
          )}
        </CardContent>
      </Card>
    );
  }

  const hint = view.applicationHint;
  const consentOnFile = Boolean(view.listing?.consentedAt);
  const needsConsentTick = form.isPublished && !consentOnFile;

  const applyHint = (): void => {
    if (!hint) return;
    setForm((current) => ({
      ...current,
      publicContactChannel: hint.publicContactChannel ?? '',
      publicContactHandle: hint.publicContactHandle ?? '',
    }));
  };

  const save = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    const result = await adminApi<PublicListingAdminView>(base, {
      method: 'PUT',
      json: {
        isPublished: form.isPublished,
        displayName: form.displayName,
        publicContactChannel: form.publicContactChannel,
        publicContactHandle: form.publicContactHandle,
        ...(needsConsentTick
          ? { consentConfirmed: form.consentConfirmed }
          : {}),
      },
    });
    setBusy(false);
    if (result.ok && result.data) {
      setView(result.data);
      setForm(formFrom(result.data));
      setMessage('Saved. The audit log has a PUBLIC_LISTING_UPDATED row.');
    } else {
      setError(result.error);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Public Directory Listing</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-6 text-sm lg:grid-cols-2">
        <div className="space-y-3">
          <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-950">
            Public data only: a brand or channel name and ONE public business
            chat handle. Never put a private mobile number here unless the
            reseller explicitly agreed to publish it as a business contact.
            Never a legal name, e-mail, address or score.
          </p>

          {hint ? (
            <p className="rounded border bg-muted p-2 text-xs">
              Application answer:{' '}
              <strong>
                {hint.publicDirectoryConsent
                  ? 'the applicant opted in to a public listing'
                  : 'the applicant did NOT opt in'}
              </strong>
              .{' '}
              {hint.publicDirectoryConsent &&
              (hint.publicContactChannel || hint.publicContactHandle) ? (
                <>
                  Suggested contact: {hint.publicContactChannel}{' '}
                  {hint.publicContactHandle}{' '}
                  <Button variant="link" size="sm" onClick={applyHint}>
                    Pre-fill
                  </Button>
                </>
              ) : null}{' '}
              This is a hint only: nothing is published without your
              confirmation below.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              No approved application with a directory answer is on file.
            </p>
          )}

          <Field
            label="Display name (public brand / channel)"
            htmlFor="pl-name"
          >
            <Input
              id="pl-name"
              maxLength={100}
              value={form.displayName}
              onChange={(event) =>
                setForm({ ...form, displayName: event.target.value })
              }
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Business chat app" htmlFor="pl-channel">
              <select
                id="pl-channel"
                className={selectClass}
                value={form.publicContactChannel}
                onChange={(event) =>
                  setForm({ ...form, publicContactChannel: event.target.value })
                }
              >
                <option value="">None</option>
                {MESSAGING_CHANNELS.map((channel) => (
                  <option key={channel} value={channel}>
                    {channel}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Public handle (no link)"
              htmlFor="pl-handle"
              hint="e.g. @mychannel or a LINE OA id"
            >
              <Input
                id="pl-handle"
                maxLength={100}
                value={form.publicContactHandle}
                onChange={(event) =>
                  setForm({ ...form, publicContactHandle: event.target.value })
                }
              />
            </Field>
          </div>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.isPublished}
              disabled={!view.canPublish && !form.isPublished}
              onChange={(event) =>
                setForm({ ...form, isPublished: event.target.checked })
              }
            />
            <span>Published in the public directory</span>
          </label>
          {!view.canPublish ? (
            <p className="text-xs text-muted-foreground">
              Only an ACTIVE reseller can be published ({view.reseller.status}).
            </p>
          ) : null}

          {needsConsentTick ? (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={form.consentConfirmed}
                onChange={(event) =>
                  setForm({ ...form, consentConfirmed: event.target.checked })
                }
              />
              <span>
                I confirm that the reseller explicitly consented to appear in
                the public directory with the details above.
              </span>
            </label>
          ) : consentOnFile ? (
            <p className="text-xs text-muted-foreground">
              Consent recorded {fmtDateTime(view.listing!.consentedAt!)}.
            </p>
          ) : null}

          {error ? <ErrorLine message={error} /> : null}
          {message ? (
            <p role="status" className="text-xs text-green-700">
              {message}
            </p>
          ) : null}
          <Button
            onClick={() => void save()}
            disabled={busy || (needsConsentTick && !form.consentConfirmed)}
          >
            {busy ? 'Saving…' : 'Save listing'}
          </Button>
        </div>

        <div className="space-y-2">
          <p className="font-medium">What buyers see now</p>
          {view.preview ? (
            <ul>
              <DirectoryCard item={view.preview} />
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              Nothing: this reseller is not shown or verified in the directory.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            {view.listedInBrowse
              ? 'Listed in the browse list.'
              : 'Not in the browse list. A buyer who types the handle sees only the handle, country and status.'}{' '}
            Saved changes only: the preview does not follow unsaved edits.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
