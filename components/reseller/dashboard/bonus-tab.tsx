'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import { CLAIM_STATUS_LABELS, labelOf } from './labels';
import {
  formatUsd,
  portalPost,
  type DashboardData,
  type PortalVideo,
} from './types';
import { VideoClaimForm } from './video-claim-form';
import { WisePayoutCard } from './wise-payout-card';
import { YouTubeCard } from './youtube-card';

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground';

function ClaimForm({
  video,
  onChanged,
}: {
  video: PortalVideo;
  onChanged: () => void;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const [views, setViews] = useState('');
  const [captured, setCaptured] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set('reportedOrganicViews', views);
    form.set('analyticsCapturedAt', new Date(captured).toISOString());
    form.set('file', file);
    const reply = await portalPost(
      `/api/reseller/videos/${encodeURIComponent(video.id)}/bonus-claim`,
      form
    );
    setBusy(false);
    if (reply.ok) {
      setViews('');
      setFile(null);
      onChanged();
      return;
    }
    const code = reply.data.code;
    setError(
      code === 'DUPLICATE_ANALYTICS_SCREENSHOT'
        ? t(
            'reseller.bonus.error_duplicate',
            'That screenshot was already used for another claim.'
          )
        : code === 'FILE_TOO_LARGE' || code === 'NOT_AN_IMAGE'
          ? t(
              'reseller.bonus.error_file',
              'The screenshot must be a JPEG, PNG or WebP image of up to 4 MB.'
            )
          : code === 'BONUS_CLAIM_WINDOW_EXPIRED'
            ? t(
                'reseller.bonus.error_window',
                'The claim period for this video has ended.'
              )
            : code === 'BONUS_CONTRACT_CAP_REACHED'
              ? t(
                  'reseller.bonus.cap_full',
                  'This contract has reached its limit of bonus videos.'
                )
              : t(
                  'reseller.bonus.error_generic',
                  'The claim could not be submitted. Check the form and try again.'
                )
    );
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-2"
      data-testid="reseller-claim-form"
    >
      <p className="font-medium text-foreground">{video.title}</p>
      {video.claimClosesAt ? (
        <p className="text-sm text-muted-foreground">
          {t('reseller.bonus.closes', 'Claim closes on {date}').replace(
            '{date}',
            formatDate(video.claimClosesAt)
          )}
        </p>
      ) : null}
      <label className="block space-y-1 text-sm">
        <span className="text-muted-foreground">
          {t('reseller.bonus.views', 'Organic views shown in your analytics')}
        </span>
        <input
          className={inputClass}
          required
          inputMode="numeric"
          pattern="[0-9]{1,10}"
          value={views}
          onChange={(e) => setViews(e.target.value)}
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="text-muted-foreground">
          {t('reseller.bonus.captured', 'Date of the screenshot')}
        </span>
        <input
          className={inputClass}
          required
          type="datetime-local"
          value={captured}
          onChange={(e) => setCaptured(e.target.value)}
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="text-muted-foreground">
          {t(
            'reseller.bonus.file',
            'Audience Analytics screenshot (JPEG, PNG or WebP, up to 4 MB)'
          )}
        </span>
        <input
          className={inputClass}
          required
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="sm" disabled={busy || !file}>
        {t('reseller.bonus.submit', 'Submit claim')}
      </Button>
    </form>
  );
}

export function BonusTab({
  data,
  onChanged,
  youtubeResult = null,
}: {
  data: DashboardData;
  onChanged: () => void;
  youtubeResult?: string | null;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const ready = data.videos.filter((v) => v.canClaimBonus);
  const waiting = data.videos.filter(
    (v) =>
      v.status === 'PUBLISHED' &&
      !v.canClaimBonus &&
      v.claimOpensAt &&
      new Date(v.claimOpensAt).getTime() > Date.now()
  );
  // published videos whose claim period ran out without a claim that stands
  const expired = data.videos.filter(
    (v) =>
      v.status === 'PUBLISHED' &&
      v.claimClosesAt !== null &&
      new Date(v.claimClosesAt).getTime() < Date.now() &&
      !data.bonusClaims.some(
        (c) => c.videoSubmissionId === v.id && c.status !== 'REJECTED'
      )
  );
  const { contract } = data;
  // each video follows its own contract: a recording (v3.3) or a screenshot (v3.1 / v3.2)
  const needsRecording = (v: PortalVideo): boolean =>
    v.claimEvidenceMode === 'VIDEO_RECORDING';
  const recordingsOnly = ready.length > 0 && ready.every(needsRecording);
  const capFull =
    contract !== null &&
    contract.maxBonusVideos !== null &&
    contract.bonusVideosUsed >= contract.maxBonusVideos;

  return (
    <div className="space-y-6">
      {data.youtube ? (
        <YouTubeCard
          status={data.youtube}
          result={youtubeResult}
          onChanged={onChanged}
        />
      ) : null}
      {data.wisePayout ? <WisePayoutCard /> : null}
      <p className="text-muted-foreground">
        {recordingsOnly
          ? t(
              'reseller.bonus.help_video',
              'When the claim window of a published video has ended, record your screen showing its analytics to claim your View Bonus.'
            )
          : t(
              'reseller.bonus.help',
              'When the claim window of a published video has ended, upload a screenshot of its Audience Analytics to claim your View Bonus.'
            )}
      </p>

      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-lg font-semibold text-foreground">
          {t('reseller.bonus.ready_title', 'Videos ready to claim')}
        </h2>
        {capFull ? (
          <p className="text-sm text-muted-foreground">
            {t(
              'reseller.bonus.cap_full',
              'This contract has reached its limit of bonus videos.'
            )}
          </p>
        ) : null}
        {ready.length === 0 ? (
          <p className="text-muted-foreground">
            {t('reseller.bonus.none_ready', 'No video is ready to claim yet.')}
          </p>
        ) : (
          ready.map((video) =>
            needsRecording(video) ? (
              <VideoClaimForm
                key={video.id}
                video={video}
                onChanged={onChanged}
              />
            ) : (
              <ClaimForm key={video.id} video={video} onChanged={onChanged} />
            )
          )
        )}
        {waiting.map((video) => (
          <p key={video.id} className="text-sm text-muted-foreground">
            {video.title}:{' '}
            {t('reseller.bonus.opens', 'claim opens on {date}').replace(
              '{date}',
              formatDate(video.claimOpensAt as string)
            )}
          </p>
        ))}
        {expired.map((video) => (
          <p key={video.id} className="text-sm text-muted-foreground">
            {video.title}:{' '}
            {t(
              'reseller.bonus.expired',
              'claim period ended on {date}'
            ).replace('{date}', formatDate(video.claimClosesAt as string))}
          </p>
        ))}
      </section>

      <section className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h2 className="text-lg font-semibold text-foreground">
          {t('reseller.bonus.claims_title', 'Your claims')}
        </h2>
        {data.bonusClaims.length === 0 ? (
          <p className="text-muted-foreground">
            {t('reseller.bonus.no_claims', 'No claims yet.')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="reseller-claims">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="p-2 text-start">
                    {t('reseller.bonus.col_video', 'Video')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.bonus.col_status', 'Status')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.bonus.col_bonus', 'Bonus')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.bonus.col_due', 'Payout due')}
                  </th>
                  <th className="p-2 text-start">
                    {t('reseller.bonus.col_reference', 'Payout reference')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.bonusClaims.map((claim) => (
                  <tr
                    key={claim.id}
                    className="border-b border-border last:border-0"
                  >
                    <td className="p-2">{claim.videoTitle ?? '-'}</td>
                    <td className="p-2">
                      {labelOf(t, CLAIM_STATUS_LABELS, claim.status)}
                      {claim.status === 'REJECTED' && claim.rejectReason
                        ? `: ${claim.rejectReason}`
                        : ''}
                    </td>
                    <td className="p-2">
                      {claim.calculatedBonusUsd
                        ? formatUsd(claim.calculatedBonusUsd)
                        : '-'}
                    </td>
                    <td className="p-2">
                      {claim.payoutDueAt ? formatDate(claim.payoutDueAt) : '-'}
                    </td>
                    <td className="p-2">{claim.payoutReference ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
