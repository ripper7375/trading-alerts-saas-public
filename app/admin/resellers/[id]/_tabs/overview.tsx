'use client';

/**
 * Overview & Contract tab: the (masked) profile, the payout reveal (Step-Up), the contracts with
 * their signed PDF, the draft / activate forms, the 7-day notice and the breach termination
 * (Step-Up). Every privileged action asks for a fresh authenticator code.
 */

import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { TRON_ADDRESS_PATTERN } from '@/lib/reseller/usdt';

import {
  adminApi,
  fmtDate,
  fmtDateTime,
  usd,
  withStepUp,
} from '../../_lib/api';
import type { ContractDto, ProfileDto, TrustedDto } from '../../_lib/types';
import { ActionDialog, Field, StatusBadge, selectClass } from '../../_lib/ui';

import { CeilingCard } from './ceiling-card';
import { PublicListingCard } from './public-listing-card';

interface Props {
  profile: ProfileDto;
  contracts: ContractDto[];
  trusted?: TrustedDto;
  reload: () => Promise<void>;
}

export function OverviewTab({
  profile,
  contracts,
  trusted,
  reload,
}: Props): React.ReactElement {
  const base = `/api/admin/resellers/${profile.id}`;
  const [message, setMessage] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | null
    | { kind: 'reveal' }
    | { kind: 'draft' }
    | { kind: 'activate'; contract: ContractDto }
    | { kind: 'notice'; contract: ContractDto }
    | { kind: 'breach'; contract: ContractDto }
    | { kind: 'suspend' }
    | { kind: 'wallets' }
  >(null);
  const [wallets, setWallets] = useState({ registered: '', payout: '' });

  // forms
  const [draft, setDraft] = useState({
    startDate: '',
    endDate: '',
    agreementLanguage: 'EN',
    governingJurisdiction: 'Thailand',
    localCourtVenue: '',
    renewedFromContractId: '',
  });
  const [sign, setSign] = useState({
    signedAt: '',
    signerName: '',
    signerEmail: '',
    scheduleASha256: '',
  });
  const [file, setFile] = useState<File | null>(null);
  const [party, setParty] = useState<'COMPANY' | 'RESELLER'>('COMPANY');
  const [reason, setReason] = useState('');
  const [fraud, setFraud] = useState(false);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const copyHash = async (contract: ContractDto): Promise<void> => {
    try {
      await navigator.clipboard.writeText(contract.scheduleASha256);
      setCopiedHash(contract.id);
      window.setTimeout(() => setCopiedHash(null), 2000);
    } catch {
      setMessage('Copy was blocked: select the hash above and copy it by hand');
    }
  };

  const done = async (text: string): Promise<null> => {
    setMessage(text);
    await reload();
    return null;
  };

  // which of the two wallet fields differ from what is on file (empty = none on file)
  const walletChange = {
    registered:
      wallets.registered.trim() !== (profile.registeredTronWallet ?? ''),
    payout: wallets.payout.trim() !== (profile.payoutWalletTrc20 ?? ''),
  };

  const activeContract = contracts.find((c) => c.status === 'ACTIVE');

  const openDocument = async (contract: ContractDto): Promise<void> => {
    const result = await adminApi<{ url: string }>(
      `${base}/contracts/${contract.id}/document`
    );
    if (result.ok && result.data)
      window.open(result.data.url, '_blank', 'noopener');
    else setMessage(result.error);
  };

  return (
    <div className="space-y-6">
      {message ? (
        <p className="rounded border bg-muted px-3 py-2 text-sm" role="status">
          {message}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3 text-base">
            {profile.fullLegalName} <StatusBadge status={profile.status} />
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-x-8 gap-y-2 text-sm md:grid-cols-2">
          <div>
            Handle: <span className="font-mono">{profile.partnerHandle}</span>
          </div>
          <div>Country: {profile.country}</div>
          <div>Platform: {profile.primaryPlatform}</div>
          <div>
            Channel:{' '}
            <a
              className="text-primary underline"
              href={profile.primaryChannelUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              {profile.primaryChannelUrl}
            </a>
          </div>
          <div>Contact: {profile.contactEmail}</div>
          <div>
            {profile.messagingChannel}: {profile.messagingHandle}
          </div>
          <div className="md:col-span-2">
            Bio / pinned link:{' '}
            <span className="break-all font-mono text-xs">
              {profile.utmUrl}
            </span>
          </div>
          <div>
            Payout ({profile.payoutMethod}):{' '}
            <span className="font-mono">
              {profile.payoutDetailsMasked ?? 'none on file'}
            </span>{' '}
            {profile.payoutDetailsMasked ? (
              <Button
                variant="link"
                size="sm"
                onClick={() => setDialog({ kind: 'reveal' })}
              >
                Reveal
              </Button>
            ) : null}
          </div>
          <div className="md:col-span-2">
            TRC-20 wallets: pays from{' '}
            <span className="break-all font-mono text-xs">
              {profile.registeredTronWallet ?? 'not registered'}
            </span>
            , bonus to{' '}
            <span className="break-all font-mono text-xs">
              {profile.payoutWalletTrc20 ?? 'none on file'}
            </span>{' '}
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                setWallets({
                  registered: profile.registeredTronWallet ?? '',
                  payout: profile.payoutWalletTrc20 ?? '',
                });
                setDialog({ kind: 'wallets' });
              }}
            >
              Edit wallets
            </Button>
          </div>
          <div>
            Tax: <StatusBadge status={profile.taxDocStatus} />{' '}
            {profile.taxIdMasked ? (
              <span className="font-mono">{profile.taxIdMasked}</span>
            ) : null}{' '}
            {profile.hasTaxDocument ? '(W-8BEN on file)' : ''}
          </div>
          {profile.suspensionReason ? (
            <div className="text-orange-700 md:col-span-2">
              Suspended: {profile.suspensionReason}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        {profile.status === 'ACTIVE' ? (
          <Button
            variant="outline"
            onClick={() => setDialog({ kind: 'suspend' })}
          >
            Suspend
          </Button>
        ) : null}
        {profile.status === 'SUSPENDED' ? (
          <Button
            variant="outline"
            onClick={async () => {
              const r = await adminApi(`${base}`, {
                method: 'PATCH',
                json: { action: 'reactivate' },
              });
              if (r.ok) await done('Reseller reactivated');
              else setMessage(r.error);
            }}
          >
            Reactivate
          </Button>
        ) : null}
        <select
          aria-label="Tax document status"
          className={`${selectClass} max-w-[12rem]`}
          value={profile.taxDocStatus}
          onChange={async (e) => {
            const r = await adminApi(`${base}`, {
              method: 'PATCH',
              json: { action: 'set_tax_status', taxDocStatus: e.target.value },
            });
            if (r.ok) await done('Tax status updated');
            else setMessage(r.error);
          }}
        >
          <option value="NOT_REQUIRED">Tax: not required</option>
          <option value="PENDING">Tax: pending</option>
          <option value="VERIFIED">Tax: verified</option>
        </select>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
          Upload W-8BEN (PDF)
          <input
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={async (e) => {
              const picked = e.target.files?.[0];
              e.target.value = '';
              if (!picked) return;
              const form = new FormData();
              form.set('file', picked);
              const r = await adminApi(`${base}`, { method: 'PATCH', form });
              if (r.ok) await done('Tax document stored');
              else setMessage(r.error);
            }}
          />
        </label>
      </div>

      <PublicListingCard resellerId={profile.id} />

      {trusted ? (
        <CeilingCard
          resellerId={profile.id}
          contractCap={activeContract?.maxUnpaidCodes ?? null}
          raised={profile.raisedUnpaidCap ?? null}
          trusted={trusted}
          reload={reload}
        />
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Contracts</CardTitle>
          <Button size="sm" onClick={() => setDialog({ kind: 'draft' })}>
            New draft contract
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {contracts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No contract yet.</p>
          ) : null}
          {contracts.map((c) => (
            <div key={c.id} className="space-y-2 rounded-md border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono">{c.contractNumber}</span>
                <StatusBadge status={c.status} />
                <span>
                  {fmtDate(c.startDate)} to {fmtDate(c.endDate)}
                </span>
                {c.renewedFromContractId ? (
                  <span className="text-xs text-muted-foreground">renewal</span>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs text-muted-foreground md:grid-cols-4">
                <span>Wholesale {usd(c.wholesalePriceUsd)}</span>
                <span>Retail floor {usd(c.retailPriceUsd)}</span>
                <span>Code {c.codeDurationDays}d</span>
                <span>Max unpaid {c.maxUnpaidCodes}</span>
                <span>Pending TTL {c.pendingCodeTtlDays}d</span>
                <span>SLA {c.remittanceSlaHours}h</span>
                <span>
                  Bonus {usd(c.viewBonusRatePer1kUsd)}/1k (cap{' '}
                  {usd(c.viewBonusCapUsd)})
                </span>
                <span>Min geo {c.minGeoSharePct}%</span>
              </div>
              <div className="break-all font-mono text-xs text-muted-foreground">
                Schedule A SHA-256:{' '}
                <span data-testid="schedule-a-sha">{c.scheduleASha256}</span> ·
                template {c.agreementTemplateVersion} ({c.agreementLanguage})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void copyHash(c)}
                >
                  {copiedHash === c.id ? 'Copied' : 'Copy Schedule A SHA-256'}
                </Button>
                {c.status === 'DRAFT' ||
                c.status === 'SCHEDULED' ||
                c.status === 'ACTIVE' ? (
                  <a
                    className="rounded-md border px-3 py-1 text-sm"
                    href={`${base}/contracts/${c.id}/draft-docx`}
                    download
                  >
                    Download Filled Draft (.docx)
                  </a>
                ) : null}
              </div>
              {c.scheduleASummary.length > 0 ? (
                <details className="rounded border bg-muted/30 px-3 py-2 text-xs">
                  <summary className="cursor-pointer font-medium">
                    Schedule A summary
                  </summary>
                  <table
                    className="mt-2 w-full text-left"
                    data-testid="schedule-a-summary"
                  >
                    <tbody>
                      {c.scheduleASummary.map((line) => (
                        <tr key={line.label} className="border-t">
                          <th className="py-1 pr-4 font-normal text-muted-foreground">
                            {line.label}
                          </th>
                          <td className="py-1">{line.value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              ) : null}
              {c.signedAt ? (
                <div className="text-xs">
                  Signed {fmtDateTime(c.signedAt)} by {c.signerName}
                </div>
              ) : null}
              {c.terminationNoticeAt ? (
                <div className="text-xs text-orange-700">
                  Notice served {fmtDate(c.terminationNoticeAt)} by{' '}
                  {c.terminatingParty}; ends {fmtDate(c.terminationEffectiveAt)}
                </div>
              ) : null}
              {c.terminationReason && c.status === 'TERMINATED_BREACH' ? (
                <div className="text-xs text-red-700">
                  Breach: {c.terminationReason}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {c.status === 'DRAFT' ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setSign({
                        signedAt: '',
                        signerName: '',
                        signerEmail: '',
                        scheduleASha256: '',
                      });
                      setFile(null);
                      setDialog({ kind: 'activate', contract: c });
                    }}
                  >
                    Activate (signed PDF)
                  </Button>
                ) : null}
                {c.hasSignedDocument ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void openDocument(c)}
                  >
                    Signed PDF
                  </Button>
                ) : null}
                {c.status === 'ACTIVE' && !c.terminationNoticeAt ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDialog({ kind: 'notice', contract: c })}
                  >
                    Serve 7-day notice
                  </Button>
                ) : null}
                {c.status === 'ACTIVE' || c.status === 'SCHEDULED' ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      setReason('');
                      setFraud(false);
                      setDialog({ kind: 'breach', contract: c });
                    }}
                  >
                    Terminate for breach
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* TRC-20 wallets: the View Bonus wallet needs a Step-Up code, the inbound wallet does not */}
      <ActionDialog
        open={dialog?.kind === 'wallets'}
        title="TRC-20 wallets"
        description="Check the address with the reseller over a channel you trust: USDT sent to a wrong address cannot be recovered. Leave a field empty to clear it. Changing the View Bonus wallet also asks for your authenticator code."
        submitLabel="Save wallets"
        stepUp={walletChange.payout}
        submitDisabled={
          (!walletChange.registered && !walletChange.payout) ||
          [wallets.registered, wallets.payout].some(
            (value) =>
              value.trim() !== '' && !TRON_ADDRESS_PATTERN.test(value.trim())
          )
        }
        onClose={() => setDialog(null)}
        onSubmit={async (code) => {
          // The View Bonus wallet first: a refused code then changes nothing at all.
          if (walletChange.payout) {
            const r = await withStepUp(code, `${base}/payout-wallet`, {
              payoutWalletTrc20: wallets.payout.trim(),
            });
            if (!r.ok) return r.error;
          }
          if (walletChange.registered) {
            const r = await adminApi(`${base}`, {
              method: 'PATCH',
              json: {
                action: 'set_tron_wallets',
                registeredTronWallet: wallets.registered.trim(),
              },
            });
            if (!r.ok) {
              if (walletChange.payout) await reload();
              return walletChange.payout
                ? `The View Bonus wallet was saved, but the inbound wallet was refused: ${r.error}`
                : r.error;
            }
          }
          await done('Wallets saved');
          return null;
        }}
      >
        <Field label="Pays from (inbound)" htmlFor="w-registered">
          <Input
            id="w-registered"
            value={wallets.registered}
            onChange={(e) =>
              setWallets({ ...wallets, registered: e.target.value })
            }
          />
        </Field>
        <Field
          label="View Bonus wallet (outbound, needs a code)"
          htmlFor="w-payout"
        >
          <Input
            id="w-payout"
            value={wallets.payout}
            onChange={(e) => setWallets({ ...wallets, payout: e.target.value })}
          />
        </Field>
      </ActionDialog>

      {/* payout reveal (Step-Up) */}
      <ActionDialog
        open={dialog?.kind === 'reveal'}
        title="Reveal payout details"
        description="Shown once, on this screen only. The reveal is recorded in the audit trail."
        submitLabel="Reveal"
        stepUp
        onClose={() => setDialog(null)}
        onSubmit={async (code) => {
          const r = await withStepUp<{
            payoutMethod: string;
            details: { account?: string };
          }>(code, `${base}/payout-details/reveal`);
          if (!r.ok || !r.data) return r.error;
          setRevealed(
            r.data.details?.account ?? JSON.stringify(r.data.details)
          );
          return null;
        }}
      />

      <Dialog
        open={revealed !== null}
        onOpenChange={(next) => (next ? undefined : setRevealed(null))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Payout details</DialogTitle>
            <DialogDescription>
              Shown once. Closing this window hides them.
            </DialogDescription>
          </DialogHeader>
          <p
            className="rounded border bg-muted px-3 py-2 font-mono text-sm"
            data-testid="revealed-payout"
          >
            {revealed}
          </p>
          <DialogFooter>
            <Button onClick={() => setRevealed(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* draft */}
      <ActionDialog
        open={dialog?.kind === 'draft'}
        title="New draft contract"
        description="Every commercial term is copied from Reseller Settings now and sealed once the contract is signed. A renewal must start on or after the end of the contract it renews."
        submitLabel="Create draft"
        submitDisabled={
          !draft.startDate || !draft.endDate || !draft.localCourtVenue
        }
        onClose={() => setDialog(null)}
        onSubmit={async () => {
          const r = await adminApi(`${base}/contracts`, {
            json: {
              startDate: new Date(draft.startDate).toISOString(),
              endDate: new Date(draft.endDate).toISOString(),
              agreementLanguage: draft.agreementLanguage,
              governingJurisdiction: draft.governingJurisdiction,
              localCourtVenue: draft.localCourtVenue,
              ...(draft.renewedFromContractId
                ? { renewedFromContractId: draft.renewedFromContractId }
                : {}),
            },
          });
          if (!r.ok)
            return r.code === 'RESELLER_PRICING_UNSET'
              ? 'Reseller pricing is not set. Save the four money settings first.'
              : r.error;
          return done('Draft contract created');
        }}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Start date" htmlFor="c-start">
            <Input
              id="c-start"
              type="date"
              value={draft.startDate}
              onChange={(e) =>
                setDraft({ ...draft, startDate: e.target.value })
              }
            />
          </Field>
          <Field label="End date" htmlFor="c-end">
            <Input
              id="c-end"
              type="date"
              value={draft.endDate}
              onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
            />
          </Field>
          <Field label="Agreement language" htmlFor="c-lang">
            <select
              id="c-lang"
              className={selectClass}
              value={draft.agreementLanguage}
              onChange={(e) =>
                setDraft({ ...draft, agreementLanguage: e.target.value })
              }
            >
              <option value="EN">English</option>
              <option value="TH">Thai</option>
            </select>
          </Field>
          <Field label="Governing jurisdiction" htmlFor="c-jur">
            <Input
              id="c-jur"
              value={draft.governingJurisdiction}
              onChange={(e) =>
                setDraft({ ...draft, governingJurisdiction: e.target.value })
              }
            />
          </Field>
          <Field label="Local court venue" htmlFor="c-venue">
            <Input
              id="c-venue"
              value={draft.localCourtVenue}
              onChange={(e) =>
                setDraft({ ...draft, localCourtVenue: e.target.value })
              }
            />
          </Field>
          <Field label="Renews contract (optional)" htmlFor="c-renew">
            <select
              id="c-renew"
              className={selectClass}
              value={draft.renewedFromContractId}
              onChange={(e) =>
                setDraft({ ...draft, renewedFromContractId: e.target.value })
              }
            >
              <option value="">Not a renewal</option>
              {activeContract ? (
                <option value={activeContract.id}>
                  {activeContract.contractNumber}
                </option>
              ) : null}
            </select>
          </Field>
        </div>
      </ActionDialog>

      {/* activate */}
      <ActionDialog
        open={dialog?.kind === 'activate'}
        title="Activate signed contract"
        description="Needs the signed PDF (4 MB max) and the Schedule A SHA-256 printed on it. Activating also gives the creator the complimentary PRO plan."
        submitLabel="Activate"
        submitDisabled={
          !file ||
          !sign.signedAt ||
          !sign.signerName ||
          !sign.signerEmail ||
          sign.scheduleASha256.length !== 64
        }
        onClose={() => setDialog(null)}
        onSubmit={async () => {
          if (dialog?.kind !== 'activate' || !file)
            return 'Choose the signed PDF';
          const form = new FormData();
          form.set('contractId', dialog.contract.id);
          form.set('signedAt', new Date(sign.signedAt).toISOString());
          form.set('signerName', sign.signerName);
          form.set('signerEmail', sign.signerEmail);
          form.set(
            'agreementTemplateVersion',
            dialog.contract.agreementTemplateVersion
          );
          form.set(
            'scheduleASha256',
            sign.scheduleASha256.trim().toLowerCase()
          );
          form.set('file', file);
          const r = await adminApi(`${base}/contracts`, { form });
          if (!r.ok) return r.error;
          return done('Contract activated');
        }}
      >
        {dialog?.kind === 'activate' ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="break-all font-mono text-xs text-muted-foreground">
              Expected Schedule A SHA-256: {dialog.contract.scheduleASha256}
            </p>
            <Button
              size="sm"
              variant="outline"
              type="button"
              onClick={() => void copyHash(dialog.contract)}
            >
              {copiedHash === dialog.contract.id
                ? 'Copied'
                : 'Copy Schedule A SHA-256'}
            </Button>
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Signed on" htmlFor="a-date">
            <Input
              id="a-date"
              type="date"
              value={sign.signedAt}
              onChange={(e) => setSign({ ...sign, signedAt: e.target.value })}
            />
          </Field>
          <Field label="Signer name" htmlFor="a-name">
            <Input
              id="a-name"
              value={sign.signerName}
              onChange={(e) => setSign({ ...sign, signerName: e.target.value })}
            />
          </Field>
          <Field label="Signer e-mail" htmlFor="a-mail">
            <Input
              id="a-mail"
              value={sign.signerEmail}
              onChange={(e) =>
                setSign({ ...sign, signerEmail: e.target.value })
              }
            />
          </Field>
          <Field label="Schedule A SHA-256" htmlFor="a-hash">
            <Input
              id="a-hash"
              value={sign.scheduleASha256}
              onChange={(e) =>
                setSign({ ...sign, scheduleASha256: e.target.value })
              }
            />
          </Field>
        </div>
        <Field label="Signed agreement (PDF)" htmlFor="a-file">
          <input
            id="a-file"
            type="file"
            accept="application/pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </Field>
      </ActionDialog>

      {/* notice */}
      <ActionDialog
        open={dialog?.kind === 'notice'}
        title="Serve 7-day termination notice"
        description="The contract stays active for 7 days, then ends automatically (Clause 9.3). Paid codes and redeemed passes are not affected."
        submitLabel="Serve notice"
        onClose={() => setDialog(null)}
        onSubmit={async () => {
          if (dialog?.kind !== 'notice') return null;
          const r = await adminApi(
            `${base}/contracts/${dialog.contract.id}/serve-notice`,
            { json: { terminatingParty: party } }
          );
          if (!r.ok) return r.error;
          return done('Notice served');
        }}
      >
        <Field label="Served by" htmlFor="n-party">
          <select
            id="n-party"
            className={selectClass}
            value={party}
            onChange={(e) => setParty(e.target.value as 'COMPANY' | 'RESELLER')}
          >
            <option value="COMPANY">DavinTrade (company)</option>
            <option value="RESELLER">Reseller</option>
          </select>
        </Field>
      </ActionDialog>

      {/* breach (Step-Up) */}
      <ActionDialog
        open={dialog?.kind === 'breach'}
        title="Terminate for breach"
        description="Immediate (Clause 9.4). Unpaid codes are revoked and the complimentary PRO plan ends. Redeemed passes and paid codes are kept unless you tick the fraud option."
        submitLabel="Terminate now"
        destructive
        stepUp
        submitDisabled={reason.trim().length < 10}
        onClose={() => setDialog(null)}
        onSubmit={async (code) => {
          if (dialog?.kind !== 'breach') return null;
          const r = await withStepUp(
            code,
            `${base}/contracts/${dialog.contract.id}/terminate-breach`,
            {
              reason: reason.trim(),
              revokeUnredeemedActive: fraud,
            }
          );
          if (!r.ok) return r.error;
          return done('Contract terminated for breach');
        }}
      >
        <Field label="Reason (at least 10 characters)" htmlFor="b-reason">
          <Textarea
            id="b-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={fraud}
            onChange={(e) => setFraud(e.target.checked)}
          />
          Fraud: also revoke paid codes that are not yet redeemed
        </label>
      </ActionDialog>

      {/* suspend */}
      <ActionDialog
        open={dialog?.kind === 'suspend'}
        title="Suspend reseller"
        submitLabel="Suspend"
        submitDisabled={reason.trim().length === 0}
        onClose={() => setDialog(null)}
        onSubmit={async () => {
          const r = await adminApi(`${base}`, {
            method: 'PATCH',
            json: { action: 'suspend', reason: reason.trim() },
          });
          if (!r.ok) return r.error;
          return done('Reseller suspended');
        }}
      >
        <Field label="Reason" htmlFor="s-reason">
          <Textarea
            id="s-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </ActionDialog>
    </div>
  );
}
