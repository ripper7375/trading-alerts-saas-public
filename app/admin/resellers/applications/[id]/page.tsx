'use client';

/**
 * `/admin/resellers/applications/[id]` (Milestone 6c): the scoring panel. Figures come from the
 * server after every change; the page computes none of them.
 */

import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type {
  ApplicationDetail,
  PersonalInfo,
} from '@/lib/reseller/application-admin-ops';
import {
  DOCUMENT_KINDS,
  PAYOUT_METHODS,
  PHONE_VERIFICATION_METHODS,
  PRIMARY_PLATFORMS,
  type DocumentKind,
} from '@/lib/reseller/application-constants';
import {
  CHECK_ITEMS,
  CHECK_ITEM_IDS,
  type CheckItemId,
  type CheckResult,
} from '@/lib/reseller/application-scoring';

import { adminApi, fmtDateTime, type ApiResult } from '../../_lib/api';
import { ErrorLine, Field, StatusBadge, selectClass } from '../../_lib/ui';

const ITEM_LABELS: Record<CheckItemId, string> = {
  emailVerified: 'Account e-mail verified',
  phoneVerified: 'Phone verified (code or call)',
  messagingReply: 'Chat app reachable and replied',
  countryConsistency: 'Country: residence, phone code, bill',
  matchIdentity: 'A↔B name matches ID, ID valid',
  matchBankHolder: 'A↔C name matches bank holder',
  matchIdBank: 'B↔C ID matches bank holder (anti-mule)',
  matchAddressBill: 'D↔A/B name and address (partial: parent or landlord)',
  videoKyc: 'Video or voice call: face matches ID',
  bankDocReadable: 'Bank document shows all 4 fields',
  walletFormat: 'TRC-20 wallet format',
  noDuplicates: 'No duplicate ID, bank, wallet or file',
  fileIntegrity: 'Clean file (no editor, or checked)',
  scanQuality: 'Sharp, uncropped scan; ID valid > 30 days',
  channelOwnership: 'Social channel ownership proven',
  channelRelevance: 'Channel active and about trading or finance',
};

const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  id: 'ID / passport',
  bank: 'Bank document',
  poa: 'Utility bill',
};

interface Draft {
  result: CheckResult;
  note: string;
}

export default function ResellerApplicationPage(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const base = `/api/admin/resellers/applications/${id}`;

  const [app, setApp] = useState<ApplicationDetail | null>(null);
  const [personal, setPersonal] = useState<PersonalInfo | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<CheckItemId, Draft>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState<string>(PHONE_VERIFICATION_METHODS[0]);
  const [phoneNote, setPhoneNote] = useState('');
  const [reason, setReason] = useState('');
  const [handle, setHandle] = useState('');
  const [platform, setPlatform] = useState<string>(PRIMARY_PLATFORMS[0]);
  const [payoutMethod, setPayoutMethod] = useState<string>(PAYOUT_METHODS[0]);
  const [payoutAccount, setPayoutAccount] = useState('');

  const load = useCallback(async () => {
    const result = await adminApi<{ application: ApplicationDetail }>(base);
    setError(result.error);
    if (result.data) setApp(result.data.application);
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (
    call: () => Promise<ApiResult<{ application?: ApplicationDetail }>>,
    after?: () => void
  ): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await call();
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data?.application) setApp(result.data.application);
    else await load();
    after?.();
  };

  if (!app) {
    return (
      <div className="space-y-2">
        <ErrorLine message={error} />
        {error ? null : <p>Loading...</p>}
      </div>
    );
  }

  const open = app.status === 'SUBMITTED' || app.status === 'UNDER_REVIEW';
  const canApprove = app.hardGatesPassed && app.phoneVerifiedAt !== null;

  const reveal = async (): Promise<void> => {
    const result = await adminApi<{ personal: PersonalInfo }>(
      `${base}/reveal`,
      {
        method: 'POST',
      }
    );
    setError(result.error);
    if (result.data) setPersonal(result.data.personal);
  };

  const view = async (kind: DocumentKind): Promise<void> => {
    const result = await adminApi<{ url: string }>(
      `${base}/document?kind=${kind}`
    );
    setError(result.error);
    if (result.data) window.location.assign(result.data.url);
  };

  const draftOf = (item: CheckItemId): Draft =>
    drafts[item] ?? {
      result: app.verificationChecklist[item]?.result ?? 'PENDING',
      note: app.verificationChecklist[item]?.note ?? '',
    };

  const saveChecklist = (): Promise<void> =>
    run(
      () =>
        adminApi(`${base}/checklist`, {
          method: 'PATCH',
          json: { items: drafts },
        }),
      () => setDrafts({})
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{app.contactEmail}</h1>
        <Link
          href="/admin/resellers/applications"
          className="text-sm underline"
        >
          Back to the queue
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <StatusBadge status={app.status} />
        <StatusBadge status={app.validationTier} />
        <span className="text-lg font-semibold">
          {app.validationScore} / 100
        </span>
        <span>Hard gates: {app.hardGatesPassed ? 'passed' : 'not passed'}</span>
      </div>
      {app.failedGates.length > 0 ? (
        <p className="text-sm text-red-600">
          Failed: {app.failedGates.join(', ')}
        </p>
      ) : null}
      {app.pendingGates.length > 0 ? (
        <p className="text-sm text-amber-700">
          Not yet reviewed: {app.pendingGates.join(', ')}
        </p>
      ) : null}

      <ErrorLine message={error} />

      <section className="grid gap-2 text-sm md:grid-cols-2">
        <p>Country: {app.country}</p>
        <p>Phone: {app.phoneMasked ?? '-'}</p>
        <p>
          Chat: {app.messagingChannel} {app.messagingHandle}
        </p>
        <p>
          Second chat: {app.secondaryMessagingChannel ?? '-'}{' '}
          {app.secondaryMessagingHandle ?? ''}
        </p>
        <p className="break-all">Wallet: {app.registeredTronWallet}</p>
        <p>Bill date: {app.utilityBillIssuedOn}</p>
        <p>Sent: {fmtDateTime(app.createdAt)}</p>
        <p>
          PDPA consent {app.pdpaConsentVersion} at{' '}
          {fmtDateTime(app.pdpaConsentAt)}
        </p>
        <p>
          Directory opt-in:{' '}
          {app.publicDirectoryConsent
            ? `${app.publicContactChannel ?? ''} ${app.publicContactHandle ?? ''}`
            : 'no'}
        </p>
        <div>
          Channels:
          <ul>
            {app.socialChannelUrls.map((url) => (
              <li key={url} className="break-all">
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  {url}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {app.docIntegrityFlags.length > 0 || app.duplicates.length > 0 ? (
        <section className="rounded-md border border-amber-400 p-3 text-sm">
          <h2 className="font-semibold">Warnings</h2>
          <ul className="list-disc ps-5">
            {app.docIntegrityFlags.map((flag, index) => (
              <li key={`${flag.code}-${index}`}>
                {flag.code}
                {flag.detail ? ` (${flag.detail})` : ''}
              </li>
            ))}
            {app.duplicates.map((match) => (
              <li key={`${match.kind}-${match.id}`}>
                {match.kind} also on {match.source.toLowerCase()} {match.id} (
                {match.status})
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-2">
        <h2 className="font-semibold">Documents and personal data</h2>
        <div className="flex flex-wrap gap-2">
          {DOCUMENT_KINDS.map((kind) => (
            <Button
              key={kind}
              variant="outline"
              size="sm"
              disabled={!app.documents[kind]}
              onClick={() => void view(kind)}
            >
              Download {DOCUMENT_LABELS[kind]}
            </Button>
          ))}
          <Button
            variant="outline"
            size="sm"
            disabled={app.piiPurgedAt !== null}
            onClick={() => void reveal()}
          >
            Reveal personal data
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Every reveal and download is logged.
        </p>
        {personal ? (
          <dl className="grid gap-1 rounded-md border border-border p-3 text-sm md:grid-cols-2">
            {Object.entries(personal).map(([key, value]) => (
              <div key={key}>
                <dt className="text-xs text-muted-foreground">{key}</dt>
                <dd className="break-all">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Phone verification</h2>
        <p className="text-sm">
          Expected code:{' '}
          <span className="font-mono font-bold">
            {app.phoneVerificationCode}
          </span>
        </p>
        {app.phoneVerifiedAt ? (
          <p className="text-sm">
            Verified {fmtDateTime(app.phoneVerifiedAt)} by{' '}
            {app.phoneVerificationMethod}
            {app.phoneVerificationNote ? `: ${app.phoneVerificationNote}` : ''}
          </p>
        ) : null}
        {open ? (
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Method" htmlFor="method">
              <select
                id="method"
                className={selectClass}
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                {PHONE_VERIFICATION_METHODS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Note (optional)" htmlFor="phoneNote">
              <Input
                id="phoneNote"
                value={phoneNote}
                maxLength={500}
                onChange={(e) => setPhoneNote(e.target.value)}
              />
            </Field>
            <Button
              disabled={busy}
              onClick={() =>
                void run(() =>
                  adminApi(`${base}/verify-phone`, {
                    json: { method, note: phoneNote },
                  })
                )
              }
            >
              Record verification
            </Button>
          </div>
        ) : null}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Checklist</h2>
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left">
              <tr>
                <th className="px-3 py-2 font-medium">Check</th>
                <th className="px-3 py-2 font-medium">Points</th>
                <th className="px-3 py-2 font-medium">Result</th>
                <th className="px-3 py-2 font-medium">Note</th>
              </tr>
            </thead>
            <tbody>
              {CHECK_ITEM_IDS.map((item) => {
                const definition = CHECK_ITEMS[item];
                const draft = draftOf(item);
                const locked = definition.auto || !open;
                const results: CheckResult[] =
                  definition.partial === null && !definition.auto
                    ? ['PENDING', 'PASS', 'FAIL']
                    : ['PENDING', 'PASS', 'PARTIAL', 'FAIL'];
                return (
                  <tr key={item} className="border-t border-border">
                    <td className="px-3 py-2">{ITEM_LABELS[item]}</td>
                    <td className="px-3 py-2">
                      {definition.points}
                      {definition.partial !== null
                        ? ` (partial ${definition.partial})`
                        : ''}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        aria-label={ITEM_LABELS[item]}
                        className={selectClass}
                        value={draft.result}
                        disabled={locked}
                        onChange={(e) =>
                          setDrafts((current) => ({
                            ...current,
                            [item]: {
                              ...draft,
                              result: e.target.value as CheckResult,
                            },
                          }))
                        }
                      >
                        {results.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      {definition.auto ? (
                        <span className="text-xs text-muted-foreground">
                          automatic
                        </span>
                      ) : (
                        <Input
                          aria-label={`Note: ${ITEM_LABELS[item]}`}
                          value={draft.note}
                          maxLength={500}
                          disabled={locked}
                          onChange={(e) =>
                            setDrafts((current) => ({
                              ...current,
                              [item]: { ...draft, note: e.target.value },
                            }))
                          }
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {open ? (
          <Button
            disabled={busy || Object.keys(drafts).length === 0}
            onClick={() => void saveChecklist()}
          >
            Save checklist
          </Button>
        ) : null}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Decision</h2>
        {open ? (
          <div className="space-y-3">
            <Button
              disabled={busy || !canApprove || Object.keys(drafts).length > 0}
              onClick={() =>
                void run(() =>
                  adminApi(`${base}/decide`, { json: { decision: 'APPROVE' } })
                )
              }
            >
              Approve
            </Button>
            <Field
              label="Rejection reason (kept after the data purge: no personal data)"
              htmlFor="reason"
            >
              <Input
                id="reason"
                value={reason}
                maxLength={1000}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <Button
              variant="destructive"
              disabled={busy || reason.trim() === ''}
              onClick={() =>
                void run(() =>
                  adminApi(`${base}/decide`, {
                    json: { decision: 'REJECT', rejectionReason: reason },
                  })
                )
              }
            >
              Reject
            </Button>
          </div>
        ) : null}
        {app.rejectionReason ? (
          <p className="text-sm">Rejected: {app.rejectionReason}</p>
        ) : null}
        {app.linkedResellerId ? (
          <Link
            href={`/admin/resellers/${app.linkedResellerId}`}
            className="text-sm underline"
          >
            Open the reseller profile
          </Link>
        ) : app.status === 'APPROVED' ? (
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Partner handle" htmlFor="handle">
              <Input
                id="handle"
                value={handle}
                maxLength={12}
                onChange={(e) => setHandle(e.target.value)}
              />
            </Field>
            <Field label="Primary platform" htmlFor="platform">
              <select
                id="platform"
                className={selectClass}
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
              >
                {PRIMARY_PLATFORMS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Payout method" htmlFor="payoutMethod">
              <select
                id="payoutMethod"
                className={selectClass}
                value={payoutMethod}
                onChange={(e) => setPayoutMethod(e.target.value)}
              >
                {PAYOUT_METHODS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Payout account"
              htmlFor="payoutAccount"
              hint="Leave empty to use the Wise or Skrill account on the application."
            >
              <Input
                id="payoutAccount"
                value={payoutAccount}
                maxLength={200}
                onChange={(e) => setPayoutAccount(e.target.value)}
              />
            </Field>
            <Button
              disabled={busy || handle.trim() === ''}
              onClick={() =>
                void run(() =>
                  adminApi(`${base}/onboard`, {
                    json: {
                      partnerHandle: handle,
                      primaryPlatform: platform,
                      payoutMethod,
                      payoutAccount,
                    },
                  })
                )
              }
            >
              Create reseller profile
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
