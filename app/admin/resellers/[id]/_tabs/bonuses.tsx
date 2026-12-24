'use client';

/**
 * Day-30 View Bonuses tab (Reseller Milestone 4, Clauses 5.2 and 5.3).
 *
 *   1. "File a claim": the Audience Analytics screenshot of a published video, once the contract's
 *      Day-N window has elapsed and before its claim deadline, within the contract's bonus-video
 *      cap. No authenticator code; nothing is decided or paid.
 *   2. Decisions (start review, approve, mark paid, reject) each ask for a fresh authenticator code
 *      (Step-Up). The call goes to money-service, which computes the bonus in integer cents from
 *      the rate and cap stamped on the claim and refuses an ineligible claim, an unverified W-8BEN
 *      and a reused payout reference. The figure shown here is a preview of that same arithmetic.
 */

import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { previewBonusUsd } from '@/lib/reseller/bonus-math';
import { claimWindow } from '@/lib/reseller/bonus-terms';
import { USDT_TRC20_METHOD, normalizeTxid } from '@/lib/reseller/usdt';

import {
  adminApi,
  fmtDate,
  fmtDateTime,
  usd,
  withStepUp,
} from '../../_lib/api';
import type { BonusClaimDto, ContractDto, VideoDto } from '../../_lib/types';
import {
  ActionDialog,
  Field,
  StatusBadge,
  WhtNotice,
  selectClass,
} from '../../_lib/ui';

interface Props {
  contracts: ContractDto[];
  videos: VideoDto[];
  claims: BonusClaimDto[];
  taxDocStatus: string;
  /** The registered TRC-20 wallet a USDT bonus is sent to. */
  payoutWallet?: string | null;
  reload: () => Promise<void>;
}

const nowLocal = (): string => new Date().toISOString().slice(0, 16);
const toIso = (local: string): string => `${local}:00.000Z`;
/** W-8BEN states under which a bonus can be paid (money-service enforces the same). */
const TAX_PAYABLE = ['VERIFIED', 'NOT_REQUIRED'];

type Decision = 'UNDER_REVIEW' | 'APPROVE' | 'PAY' | 'REJECT';
const OPEN_STATES = ['SUBMITTED', 'UNDER_REVIEW'];

export function BonusesTab({
  contracts,
  videos,
  claims,
  taxDocStatus,
  payoutWallet,
  reload,
}: Props): React.ReactElement {
  const [message, setMessage] = useState<string | null>(null);

  // file a claim
  const [filing, setFiling] = useState(false);
  const [videoId, setVideoId] = useState('');
  const [reportedViews, setReportedViews] = useState('');
  const [capturedAt, setCapturedAt] = useState(nowLocal());
  const [shot, setShot] = useState<File | null>(null);

  // decisions
  const [deciding, setDeciding] = useState<{
    claim: BonusClaimDto;
    action: Decision;
  } | null>(null);
  const [views, setViews] = useState('');
  const [geo, setGeo] = useState('');
  const [bot, setBot] = useState(false);
  const [method, setMethod] = useState('WISE');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(nowLocal());
  const [reason, setReason] = useState('');

  const windowOf = (
    v: VideoDto
  ): { opens: number; closes: number | null } | null => {
    const contract = contracts.find((c) => c.id === v.contractId);
    if (!contract || !v.publishedAt) return null;
    const period = claimWindow({
      publishedAt: new Date(v.publishedAt),
      windowDays: contract.viewBonusWindowDays,
      graceDays: contract.viewBonusGraceDays,
      priorClaims: claims
        .filter((c) => c.videoSubmissionId === v.id)
        .map((c) => ({
          status: c.status,
          reviewedAt: c.reviewedAt ? new Date(c.reviewedAt) : null,
        })),
    });
    return {
      opens: period.opensAt.getTime(),
      closes: period.closesAt?.getTime() ?? null,
    };
  };
  const hasOpenClaim = (id: string): boolean =>
    claims.some((c) => c.videoSubmissionId === id && c.status !== 'REJECTED');
  /** Non-rejected claims of a contract: what its bonus-video cap counts. */
  const slotsUsed = (contractId: string): number =>
    claims.filter((c) => c.contractId === contractId && c.status !== 'REJECTED')
      .length;
  const capReached = (contractId: string): boolean => {
    const max = contracts.find(
      (c) => c.id === contractId
    )?.maxBonusVideosPerContract;
    return typeof max === 'number' && slotsUsed(contractId) >= max;
  };
  /** Recording contracts take no screenshot: the reseller uploads the recording in the portal. */
  const takesScreenshot = (contractId: string): boolean =>
    contracts.find((c) => c.id === contractId)?.bonusEvidenceMode !==
    'VIDEO_RECORDING';
  const eligible = videos.filter((v) => {
    const period = windowOf(v);
    return (
      takesScreenshot(v.contractId) &&
      v.status === 'PUBLISHED' &&
      v.prePublishApproved &&
      period !== null &&
      period.opens <= Date.now() &&
      (period.closes === null || Date.now() <= period.closes) &&
      !hasOpenClaim(v.id) &&
      !capReached(v.contractId)
    );
  });
  const waiting = videos.filter((v) => {
    const period = windowOf(v);
    return (
      v.status === 'PUBLISHED' && period !== null && period.opens > Date.now()
    );
  });
  const claimPeriods = videos.flatMap((v) => {
    const period = windowOf(v);
    return v.status === 'PUBLISHED' && period && !hasOpenClaim(v.id)
      ? [{ video: v, ...period }]
      : [];
  });

  const viewScreenshot = async (c: BonusClaimDto): Promise<void> => {
    const r = await adminApi<{ url: string }>(
      `/api/admin/resellers/bonus-claims/${c.id}/screenshot`
    );
    if (r.ok && r.data) window.open(r.data.url, '_blank', 'noopener');
    else setMessage(r.error);
  };

  const open = (claim: BonusClaimDto, action: Decision): void => {
    setViews(
      claim.verifiedOrganicViews !== null
        ? String(claim.verifiedOrganicViews)
        : claim.reportedOrganicViews === null
          ? ''
          : String(claim.reportedOrganicViews)
    );
    setGeo(claim.targetGeoSharePct ?? '');
    setBot(claim.botCheckPassed);
    setMethod('WISE');
    setReference('');
    setPaidAt(nowLocal());
    setReason('');
    setDeciding({ claim, action });
  };

  const contractOf = (c: BonusClaimDto): ContractDto | undefined =>
    contracts.find((k) => k.id === c.contractId);

  const preview = deciding
    ? previewBonusUsd({
        verifiedOrganicViews: views,
        ratePer1kUsd: deciding.claim.ratePer1kUsd,
        capUsd: deciding.claim.capUsd,
      })
    : null;
  const minGeo = deciding ? contractOf(deciding.claim)?.minGeoSharePct : null;
  const geoNumber = geo.trim() === '' ? NaN : Number(geo);
  /** The claim's own stamp decides whether the target-country share is asked for. */
  const geoRequired = deciding?.claim.bonusGeoMode !== 'VIEWS_ONLY';
  const geoOk = !geoRequired
    ? true
    : minGeo !== null && minGeo !== undefined && !Number.isNaN(geoNumber)
      ? Math.round(geoNumber * 100) >= Math.round(Number(minGeo) * 100)
      : false;
  const geoInRange =
    !geoRequired && geo.trim() === ''
      ? true
      : !Number.isNaN(geoNumber) && geoNumber >= 0 && geoNumber <= 100;
  const taxOk = TAX_PAYABLE.includes(taxDocStatus);
  // USDT is paid only to the registered wallet, and its reference is the TXID
  const usdtOk =
    method !== USDT_TRC20_METHOD ||
    (Boolean(payoutWallet) && normalizeTxid(reference) !== null);

  const decisionBody = (): Record<string, unknown> => {
    if (!deciding) return {};
    const reviewed = {
      verifiedOrganicViews: Number(views),
      ...(geo.trim() === '' ? {} : { targetGeoSharePct: Number(geo) }),
      botCheckPassed: bot,
    };
    switch (deciding.action) {
      case 'UNDER_REVIEW':
        return { action: 'UNDER_REVIEW' };
      case 'APPROVE':
        return { action: 'APPROVE', ...reviewed };
      case 'PAY':
        return {
          action: 'PAY',
          ...reviewed,
          payoutMethod: method,
          payoutReference: reference.trim(),
          paidAt: toIso(paidAt),
        };
      case 'REJECT':
        return { action: 'REJECT', rejectReason: reason.trim() };
    }
  };

  const reviewedValid =
    /^\d{1,10}$/.test(views.trim()) &&
    geoInRange &&
    geoOk &&
    bot &&
    preview !== null &&
    preview !== '0.00';

  const submitDisabled = ((): boolean => {
    if (!deciding) return true;
    switch (deciding.action) {
      case 'UNDER_REVIEW':
        return false;
      case 'APPROVE':
        return !reviewedValid;
      case 'PAY':
        return (
          !reviewedValid ||
          !taxOk ||
          !usdtOk ||
          reference.trim().length < 3 ||
          !paidAt
        );
      case 'REJECT':
        return reason.trim().length < 10;
    }
  })();

  const titles: Record<Decision, string> = {
    UNDER_REVIEW: 'Start review',
    APPROVE: 'Approve the bonus',
    PAY: 'Mark the bonus as paid',
    REJECT: 'Reject the claim',
  };

  return (
    <div className="space-y-4">
      {message ? (
        <p className="rounded border bg-muted px-3 py-2 text-sm" role="status">
          {message}
        </p>
      ) : null}
      <WhtNotice />
      <div className="flex flex-wrap items-center gap-4">
        <Button
          disabled={eligible.length === 0}
          onClick={() => {
            setVideoId(eligible[0]?.id ?? '');
            setReportedViews('');
            setCapturedAt(nowLocal());
            setShot(null);
            setFiling(true);
          }}
        >
          File Day-30 claim
        </Button>
        <span className="text-sm text-muted-foreground">
          {eligible.length} video(s) ready · {waiting.length} still inside the
          window · W-8BEN status: <strong>{taxDocStatus}</strong>
        </span>
      </div>
      <ul className="space-y-1 text-xs text-muted-foreground">
        {contracts
          .filter((c) => videos.some((v) => v.contractId === c.id))
          .map((c) => (
            <li key={c.id}>
              {c.contractNumber}: bonus videos {slotsUsed(c.id)} /{' '}
              {c.maxBonusVideosPerContract ?? 'no limit'} · geo mode{' '}
              {c.bonusGeoMode}
              {c.bonusGeoMode === 'VIEWS_AND_GEO'
                ? ` on ${c.bonusGeoPlatforms.join(', ')}`
                : ''}
            </li>
          ))}
        {claimPeriods.map((p) => (
          <li key={p.video.id}>
            {p.video.title}: claim opens{' '}
            {fmtDate(new Date(p.opens).toISOString())}
            {p.closes === null
              ? ', no deadline'
              : `, closes ${fmtDate(new Date(p.closes).toISOString())}`}
          </li>
        ))}
      </ul>
      {!taxOk ? (
        <p className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The W-8BEN is not verified. A bonus can be approved but not paid until
          the status is VERIFIED or NOT_REQUIRED (Overview tab).
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">View Bonus claims</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Video</th>
                <th className="px-4 py-2">Views</th>
                <th className="px-4 py-2">Target share</th>
                <th className="px-4 py-2">Bonus</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Payout</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {claims.map((c) => (
                <tr key={c.id} className="border-b align-top last:border-0">
                  <td className="px-4 py-2">
                    <div className="font-medium">{c.videoTitle ?? '-'}</div>
                    <div className="text-xs text-muted-foreground">
                      {c.evidenceType === 'VIDEO' ? 'recording' : 'screenshot'}{' '}
                      of {fmtDate(c.analyticsCapturedAt)}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    {c.reportedOrganicViews === null
                      ? 'not typed (recording)'
                      : `${c.reportedOrganicViews.toLocaleString('en-US')} reported`}
                    {c.verifiedOrganicViews !== null ? (
                      <div className="text-xs text-muted-foreground">
                        {c.verifiedOrganicViews.toLocaleString('en-US')}{' '}
                        verified
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-2">
                    {c.targetGeoSharePct !== null
                      ? `${c.targetGeoSharePct}%`
                      : '-'}
                    <div className="text-xs text-muted-foreground">
                      {c.bonusGeoMode === 'VIEWS_ONLY'
                        ? 'Not required (VIEWS_ONLY)'
                        : c.geoVerified
                          ? 'geo ok'
                          : 'geo not verified'}{' '}
                      · {c.botCheckPassed ? 'bot check ok' : 'bot check open'}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    {usd(c.calculatedBonusUsd)}
                    <div className="text-xs text-muted-foreground">
                      {usd(c.ratePer1kUsd)} per 1,000, cap {usd(c.capUsd)}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <StatusBadge status={c.status} />
                    {c.rejectReason ? (
                      <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                        {c.rejectReason}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-2 text-xs">
                    {c.status === 'PAID' ? (
                      <>
                        {c.payoutMethod} {c.payoutReference}
                        <div>{fmtDateTime(c.paidAt)}</div>
                      </>
                    ) : c.payoutDueAt ? (
                      <>due {fmtDate(c.payoutDueAt)}</>
                    ) : (
                      '-'
                    )}
                  </td>
                  <td className="space-x-2 space-y-1 px-4 py-2 text-right">
                    {c.hasScreenshot ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void viewScreenshot(c)}
                      >
                        {c.evidenceType === 'VIDEO'
                          ? 'Recording'
                          : 'Screenshot'}
                      </Button>
                    ) : c.screenshotPurged ? (
                      <span className="text-xs text-muted-foreground">
                        evidence deleted
                      </span>
                    ) : null}
                    {c.status === 'SUBMITTED' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => open(c, 'UNDER_REVIEW')}
                      >
                        Start review
                      </Button>
                    ) : null}
                    {OPEN_STATES.includes(c.status) ? (
                      <Button size="sm" onClick={() => open(c, 'APPROVE')}>
                        Approve
                      </Button>
                    ) : null}
                    {OPEN_STATES.includes(c.status) ||
                    c.status === 'APPROVED' ? (
                      <>
                        <Button size="sm" onClick={() => open(c, 'PAY')}>
                          Mark paid
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => open(c, 'REJECT')}
                        >
                          Reject
                        </Button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
              {claims.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No claims yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <ActionDialog
        open={filing}
        title="File a Day-30 claim"
        description="Attach the Audience Analytics screenshot taken after the window closed. This records the claim for review; it decides and pays nothing."
        submitLabel="File claim"
        submitDisabled={
          !videoId || !/^\d{1,10}$/.test(reportedViews.trim()) || !shot
        }
        onClose={() => setFiling(false)}
        onSubmit={async () => {
          const form = new FormData();
          form.set('reportedOrganicViews', reportedViews.trim());
          form.set('analyticsCapturedAt', toIso(capturedAt));
          if (shot) form.set('file', shot);
          const r = await adminApi(
            `/api/admin/resellers/videos/${videoId}/bonus-claim`,
            { form }
          );
          if (!r.ok) return r.error;
          setMessage('Claim filed. Review it, then approve or reject.');
          await reload();
          return null;
        }}
      >
        <Field label="Video" htmlFor="b-video">
          <select
            id="b-video"
            className={selectClass}
            value={videoId}
            onChange={(e) => setVideoId(e.target.value)}
          >
            {eligible.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Organic views the creator reports" htmlFor="b-views">
          <Input
            id="b-views"
            inputMode="numeric"
            value={reportedViews}
            onChange={(e) => setReportedViews(e.target.value)}
          />
        </Field>
        <Field label="Screenshot taken (UTC)" htmlFor="b-at">
          <Input
            id="b-at"
            type="datetime-local"
            value={capturedAt}
            onChange={(e) => setCapturedAt(e.target.value)}
          />
        </Field>
        <Field
          label="Audience Analytics screenshot (JPEG / PNG / WebP, 4 MB max)"
          htmlFor="b-shot"
        >
          <input
            id="b-shot"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setShot(e.target.files?.[0] ?? null)}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={deciding !== null}
        title={deciding ? titles[deciding.action] : ''}
        description={
          deciding?.action === 'REJECT'
            ? 'Rejecting frees the screenshot, so a corrected claim can be filed.'
            : deciding?.action === 'UNDER_REVIEW'
              ? 'Marks the claim as being checked.'
              : 'The bonus is computed from the verified views in whole cents, from the rate and cap stamped on this claim.'
        }
        submitLabel={deciding ? titles[deciding.action] : 'Submit'}
        destructive={deciding?.action === 'REJECT'}
        stepUp
        submitDisabled={submitDisabled}
        onClose={() => setDeciding(null)}
        onSubmit={async (code) => {
          if (!deciding) return null;
          const r = await withStepUp(
            code,
            `/api/admin/resellers/bonus-claims/${deciding.claim.id}`,
            decisionBody(),
            'PATCH'
          );
          if (!r.ok) return r.error;
          setMessage(`${titles[deciding.action]}: done.`);
          await reload();
          return null;
        }}
      >
        {deciding?.action === 'APPROVE' || deciding?.action === 'PAY' ? (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Field label="Verified organic views" htmlFor="d-views">
                <Input
                  id="d-views"
                  inputMode="numeric"
                  value={views}
                  onChange={(e) => setViews(e.target.value)}
                />
              </Field>
              <Field
                label="Share from the target countries (%)"
                htmlFor="d-geo"
                hint={
                  !geoRequired
                    ? 'Not required (VIEWS_ONLY). Optional.'
                    : minGeo
                      ? `The contract requires at least ${minGeo}%.`
                      : undefined
                }
              >
                <Input
                  id="d-geo"
                  inputMode="decimal"
                  value={geo}
                  onChange={(e) => setGeo(e.target.value)}
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={bot}
                onChange={(e) => setBot(e.target.checked)}
              />
              Bot / paid-traffic check passed
            </label>
            <p className="rounded border bg-muted px-3 py-2 text-sm">
              Bonus preview:{' '}
              <strong>{preview === null ? '-' : usd(preview)}</strong>
              {deciding ? (
                <span className="text-muted-foreground">
                  {' '}
                  (one {usd(deciding.claim.ratePer1kUsd)} step per full 1,000
                  views, capped at {usd(deciding.claim.capUsd)})
                </span>
              ) : null}
            </p>
            {geo.trim() !== '' && !geoOk ? (
              <p role="alert" className="text-sm text-red-600">
                The target-country share is below the contract minimum: this
                claim cannot be approved or paid. Reject it instead.
              </p>
            ) : null}
          </>
        ) : null}

        {deciding?.action === 'PAY' ? (
          <>
            {!taxOk ? (
              <p role="alert" className="text-sm text-red-600">
                The W-8BEN status is {taxDocStatus}. Verify it on the Overview
                tab before paying (no authenticator code is spent until then).
              </p>
            ) : null}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Field label="Paid with" htmlFor="d-method">
                <select
                  id="d-method"
                  className={selectClass}
                  value={method}
                  onChange={(e) => setMethod(e.target.value)}
                >
                  <option value="SKRILL">Skrill</option>
                  <option value="WISE">Wise</option>
                  <option value="USDT_TRC20">USDT (TRC-20)</option>
                </select>
              </Field>
              <Field label="Paid at (UTC)" htmlFor="d-paid">
                <Input
                  id="d-paid"
                  type="datetime-local"
                  value={paidAt}
                  onChange={(e) => setPaidAt(e.target.value)}
                />
              </Field>
            </div>
            {method === USDT_TRC20_METHOD ? (
              payoutWallet ? (
                <p className="rounded border bg-muted px-3 py-2 text-sm">
                  Send to{' '}
                  <span className="break-all font-mono">{payoutWallet}</span>
                </p>
              ) : (
                <p role="alert" className="text-sm text-red-600">
                  No TRC-20 payout wallet on file. Add it on the Overview tab
                  before paying in USDT.
                </p>
              )
            ) : null}
            <Field
              label="Payout reference"
              htmlFor="d-ref"
              hint="The Skrill or Wise transaction id, or the 64-hex USDT TXID. Each reference can be used once."
            >
              <Input
                id="d-ref"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </Field>
          </>
        ) : null}

        {deciding?.action === 'REJECT' ? (
          <Field
            label="Reason"
            htmlFor="d-reason"
            hint="At least 10 characters; it is kept on the claim."
          >
            <Textarea
              id="d-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        ) : null}
      </ActionDialog>
    </div>
  );
}
