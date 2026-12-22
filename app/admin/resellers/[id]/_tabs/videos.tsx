'use client';

/**
 * Video Compliance & Spark Ads tab (Reseller Milestone 4, Clauses 5.1, 6 and 7).
 *
 *   draft submitted -> 7-point pre-publish review -> approved | changes requested | rejected
 *   approved -> published (link + date inside the contract term)
 *   approved / published -> Spark Ads / Partnership Ads codes (stored encrypted, shown only on an
 *   explicit, audited reveal)
 *   any live video -> compliance strike
 *
 * None of these calls moves money, so none needs an authenticator code. A code is never in a list
 * response: the table only knows that one is on file and when it expires.
 */

import React, { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';

import { adminApi, fmtDate, fmtDateTime } from '../../_lib/api';
import type { VideoDto } from '../../_lib/types';
import { ActionDialog, Field, StatusBadge, selectClass } from '../../_lib/ui';

interface Props {
  resellerId: string;
  videos: VideoDto[];
  complianceStrikes: number;
  /** The reseller has an active contract in term (a draft can only be submitted then). */
  canSubmit: boolean;
  reload: () => Promise<void>;
}

const CHECKS = [
  ['checkEducationalFraming', 'Educational framing (no hype)'],
  ['checkNoProfitGuarantee', 'No profit guarantee or income claim'],
  ['checkNoExactSlCalls', 'No exact entry / stop-loss / take-profit calls'],
  ['checkNoFakeBalancesOrAi', 'No fake balances, screenshots or AI claims'],
  ['checkCommercialDisclosed', 'Commercial relationship disclosed'],
  ['checkAge18PlusTargeted', 'Targeted at adults (18+) only'],
  ['checkUtmLinkPlaced', 'Bio / pinned tracking link in place'],
] as const;
type CheckKey = (typeof CHECKS)[number][0];

const PLATFORMS = [
  ['TIKTOK', 'TikTok'],
  ['INSTAGRAM_REELS', 'Instagram Reels'],
  ['FACEBOOK_REELS', 'Facebook Reels'],
  ['YOUTUBE_SHORTS', 'YouTube Shorts'],
  ['X', 'X'],
] as const;

const nowLocal = (): string => new Date().toISOString().slice(0, 16);
/** A `datetime-local` value is read as UTC (the whole console shows UTC). */
const toIso = (local: string): string => `${local}:00.000Z`;
const checksPassed = (v: VideoDto): number =>
  CHECKS.filter(([key]) => v[key]).length;

export function VideosTab({
  resellerId,
  videos,
  complianceStrikes,
  canSubmit,
  reload,
}: Props): React.ReactElement {
  const base = `/api/admin/resellers/${resellerId}/videos`;
  const [message, setMessage] = useState<string | null>(null);

  // submit a draft
  const [submitting, setSubmitting] = useState(false);
  const [platform, setPlatform] = useState('TIKTOK');
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [draftUrl, setDraftUrl] = useState('');

  // review
  const [reviewing, setReviewing] = useState<VideoDto | null>(null);
  const [checks, setChecks] =
    useState<Record<CheckKey, boolean>>(emptyChecks());
  const [decision, setDecision] = useState<
    'APPROVE' | 'REQUEST_CHANGES' | 'REJECT'
  >('APPROVE');
  const [notes, setNotes] = useState('');
  const [xIsVideo, setXIsVideo] = useState(false);

  // publish
  const [publishing, setPublishing] = useState<VideoDto | null>(null);
  const [publishedUrl, setPublishedUrl] = useState('');
  const [publishedAt, setPublishedAt] = useState(nowLocal());

  // ad codes
  const [coding, setCoding] = useState<VideoDto | null>(null);
  const [sparkCode, setSparkCode] = useState('');
  const [sparkRequested, setSparkRequested] = useState('');
  const [sparkExpires, setSparkExpires] = useState('');
  const [metaCode, setMetaCode] = useState('');
  const [metaExpires, setMetaExpires] = useState('');

  // reveal
  const [revealing, setRevealing] = useState<{
    video: VideoDto;
    kind: 'SPARK' | 'META_PARTNERSHIP';
  } | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);

  // strike
  const [striking, setStriking] = useState<VideoDto | null>(null);
  const [strikeReason, setStrikeReason] = useState('');

  const allChecked = CHECKS.every(([key]) => checks[key]);
  const needsXCheck = reviewing?.platform === 'X';

  const patch = async (
    body: Record<string, unknown>
  ): Promise<string | null> => {
    const r = await adminApi(base, { method: 'PATCH', json: body });
    if (!r.ok) return r.error;
    await reload();
    return null;
  };

  // the plaintext leaves the page state as soon as its dialog closes
  const closeRevealed = (): void => setRevealed(null);

  return (
    <div className="space-y-4">
      {message ? (
        <p className="rounded border bg-muted px-3 py-2 text-sm" role="status">
          {message}
        </p>
      ) : null}
      <div className="flex items-center gap-4">
        <Button
          disabled={!canSubmit}
          onClick={() => {
            setPlatform('TIKTOK');
            setTitle('');
            setCaption('');
            setDraftUrl('');
            setSubmitting(true);
          }}
        >
          Submit draft video
        </Button>
        <span className="text-sm text-muted-foreground">
          Compliance strikes: <strong>{complianceStrikes}</strong>
          {canSubmit ? '' : ' · a draft needs an active contract in term'}
        </span>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Videos (pre-publish review)
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Video</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Checks</th>
                <th className="px-4 py-2">Published</th>
                <th className="px-4 py-2">Ad codes</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {videos.map((v) => {
                const live =
                  v.status === 'APPROVED' || v.status === 'PUBLISHED';
                return (
                  <tr key={v.id} className="border-b align-top last:border-0">
                    <td className="px-4 py-2">
                      <div className="font-medium">{v.title}</div>
                      <div className="text-xs text-muted-foreground">
                        {v.platform} · submitted {fmtDate(v.createdAt)}
                      </div>
                      {v.draftUrl ? (
                        <a
                          href={v.draftUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-primary underline"
                        >
                          Draft
                        </a>
                      ) : null}
                      {v.reviewNotes ? (
                        <p className="mt-1 max-w-xs text-xs text-muted-foreground">
                          {v.reviewNotes}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-2">
                      <StatusBadge status={v.status} />
                    </td>
                    <td className="px-4 py-2">
                      {checksPassed(v)} / {CHECKS.length}
                      {v.reviewedAt ? (
                        <div className="text-xs text-muted-foreground">
                          {fmtDateTime(v.reviewedAt)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2">
                      {v.publishedAt ? (
                        <>
                          {fmtDateTime(v.publishedAt)}
                          {v.publishedUrl ? (
                            <div>
                              <a
                                href={v.publishedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs text-primary underline"
                              >
                                Open
                              </a>
                            </div>
                          ) : null}
                        </>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="space-y-1 px-4 py-2 text-xs">
                      <div>
                        Spark Ads:{' '}
                        {v.hasSparkAdsCode
                          ? `on file, expires ${fmtDate(v.sparkAdsExpiresAt)}`
                          : v.sparkAdsExpiresAt
                            ? `expired ${fmtDate(v.sparkAdsExpiresAt)}`
                            : '-'}
                      </div>
                      <div>
                        Partnership Ads:{' '}
                        {v.hasMetaPartnershipCode
                          ? `on file, expires ${fmtDate(v.metaPartnershipExpiresAt)}`
                          : v.metaPartnershipExpiresAt
                            ? `expired ${fmtDate(v.metaPartnershipExpiresAt)}`
                            : '-'}
                      </div>
                    </td>
                    <td className="space-x-2 space-y-1 px-4 py-2 text-right">
                      {v.status === 'DRAFT_SUBMITTED' ||
                      v.status === 'CHANGES_REQUESTED' ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setChecks(emptyChecks());
                            setDecision('APPROVE');
                            setNotes('');
                            setXIsVideo(false);
                            setReviewing(v);
                          }}
                        >
                          Review
                        </Button>
                      ) : null}
                      {v.status === 'APPROVED' ? (
                        <Button
                          size="sm"
                          onClick={() => {
                            setPublishedUrl('');
                            setPublishedAt(nowLocal());
                            setPublishing(v);
                          }}
                        >
                          Mark published
                        </Button>
                      ) : null}
                      {live ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSparkCode('');
                            setSparkRequested('');
                            setSparkExpires('');
                            setMetaCode('');
                            setMetaExpires('');
                            setCoding(v);
                          }}
                        >
                          Ad codes
                        </Button>
                      ) : null}
                      {v.hasSparkAdsCode ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setRevealing({ video: v, kind: 'SPARK' })
                          }
                        >
                          Reveal Spark
                        </Button>
                      ) : null}
                      {v.hasMetaPartnershipCode ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setRevealing({ video: v, kind: 'META_PARTNERSHIP' })
                          }
                        >
                          Reveal Partnership
                        </Button>
                      ) : null}
                      {v.status !== 'REJECTED' &&
                      v.status !== 'COMPLIANCE_STRIKE' ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            setStrikeReason('');
                            setStriking(v);
                          }}
                        >
                          Strike
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {videos.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-6 text-center text-muted-foreground"
                  >
                    No videos yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <ActionDialog
        open={submitting}
        title="Submit a draft video"
        description="The draft must be reviewed against the 7 compliance checks before it is published."
        submitLabel="Submit draft"
        submitDisabled={!title.trim() || !draftUrl.trim()}
        onClose={() => setSubmitting(false)}
        onSubmit={async () => {
          const r = await adminApi(base, {
            method: 'POST',
            json: {
              platform,
              title: title.trim(),
              ...(caption.trim() ? { captionText: caption.trim() } : {}),
              draftUrl: draftUrl.trim(),
            },
          });
          if (!r.ok) return r.error;
          setMessage('Draft submitted for review.');
          await reload();
          return null;
        }}
      >
        <Field label="Platform" htmlFor="v-platform">
          <select
            id="v-platform"
            className={selectClass}
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          >
            {PLATFORMS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Title" htmlFor="v-title">
          <Input
            id="v-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Draft link (https://)" htmlFor="v-draft">
          <Input
            id="v-draft"
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
          />
        </Field>
        <Field label="Caption" htmlFor="v-caption">
          <Textarea
            id="v-caption"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={reviewing !== null}
        title={`Pre-publish review: ${reviewing?.title ?? ''}`}
        description="A video is approved only when all 7 checks pass."
        submitLabel={
          decision === 'APPROVE'
            ? 'Approve for publishing'
            : decision === 'REJECT'
              ? 'Reject video'
              : 'Request changes'
        }
        destructive={decision === 'REJECT'}
        submitDisabled={
          (decision === 'APPROVE' &&
            (!allChecked || (needsXCheck && !xIsVideo))) ||
          (decision !== 'APPROVE' && notes.trim().length < 10)
        }
        onClose={() => setReviewing(null)}
        onSubmit={async () => {
          if (!reviewing) return null;
          const message = await patch({
            action: 'review',
            videoId: reviewing.id,
            decision,
            ...checks,
            ...(needsXCheck ? { checkXVideoPost: xIsVideo } : {}),
            ...(notes.trim() ? { reviewNotes: notes.trim() } : {}),
          });
          if (!message) setMessage('Review saved.');
          return message;
        }}
      >
        <div className="space-y-1 rounded border p-2 text-sm">
          {CHECKS.map(([key, label]) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={checks[key]}
                onChange={(e) =>
                  setChecks((c) => ({ ...c, [key]: e.target.checked }))
                }
              />
              {label}
            </label>
          ))}
          {needsXCheck ? (
            <label className="flex items-center gap-2 border-t pt-1">
              <input
                type="checkbox"
                checked={xIsVideo}
                onChange={(e) => setXIsVideo(e.target.checked)}
              />
              This X post is a video (not a text or image post)
            </label>
          ) : null}
        </div>
        <Field label="Decision" htmlFor="v-decision">
          <select
            id="v-decision"
            className={selectClass}
            value={decision}
            onChange={(e) =>
              setDecision(
                e.target.value as 'APPROVE' | 'REQUEST_CHANGES' | 'REJECT'
              )
            }
          >
            <option value="APPROVE">Approve</option>
            <option value="REQUEST_CHANGES">Request changes</option>
            <option value="REJECT">Reject</option>
          </select>
        </Field>
        <Field
          label="Notes"
          htmlFor="v-notes"
          hint={
            decision === 'APPROVE'
              ? 'Optional.'
              : 'Required: say what has to change (at least 10 characters).'
          }
        >
          <Textarea
            id="v-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={publishing !== null}
        title={`Mark published: ${publishing?.title ?? ''}`}
        description="The publish date must be after the approval and inside the contract term."
        submitLabel="Mark published"
        submitDisabled={!publishedUrl.trim() || !publishedAt}
        onClose={() => setPublishing(null)}
        onSubmit={async () => {
          if (!publishing) return null;
          const message = await patch({
            action: 'publish',
            videoId: publishing.id,
            publishedUrl: publishedUrl.trim(),
            publishedAt: toIso(publishedAt),
          });
          if (!message) setMessage('Video marked as published.');
          return message;
        }}
      >
        <Field label="Public link (https://)" htmlFor="p-url">
          <Input
            id="p-url"
            value={publishedUrl}
            onChange={(e) => setPublishedUrl(e.target.value)}
          />
        </Field>
        <Field label="Published at (UTC)" htmlFor="p-at">
          <Input
            id="p-at"
            type="datetime-local"
            value={publishedAt}
            onChange={(e) => setPublishedAt(e.target.value)}
          />
        </Field>
      </ActionDialog>

      <ActionDialog
        open={coding !== null}
        title={`Ad authorization codes: ${coding?.title ?? ''}`}
        description="Stored encrypted. A code is valid for 30 to 60 days; enter the expiry the platform shows. Leave a pair blank to keep what is on file."
        submitLabel="Store codes"
        submitDisabled={
          !(
            (sparkCode.trim() && sparkExpires) ||
            (metaCode.trim() && metaExpires)
          ) ||
          Boolean(sparkCode.trim() && !sparkExpires) ||
          Boolean(metaCode.trim() && !metaExpires)
        }
        onClose={() => setCoding(null)}
        onSubmit={async () => {
          if (!coding) return null;
          const message = await patch({
            action: 'set_ad_codes',
            videoId: coding.id,
            ...(sparkCode.trim()
              ? {
                  sparkAdsAuthCode: sparkCode.trim(),
                  sparkAdsExpiresAt: toIso(sparkExpires),
                  ...(sparkRequested
                    ? { sparkAdsRequestedAt: toIso(sparkRequested) }
                    : {}),
                }
              : {}),
            ...(metaCode.trim()
              ? {
                  metaPartnershipCode: metaCode.trim(),
                  metaPartnershipExpiresAt: toIso(metaExpires),
                }
              : {}),
          });
          if (!message) setMessage('Ad codes stored (encrypted).');
          return message;
        }}
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Spark Ads authorization code" htmlFor="c-spark">
            <Input
              id="c-spark"
              autoComplete="off"
              value={sparkCode}
              onChange={(e) => setSparkCode(e.target.value)}
            />
          </Field>
          <Field label="Spark Ads expires (UTC)" htmlFor="c-spark-exp">
            <Input
              id="c-spark-exp"
              type="datetime-local"
              value={sparkExpires}
              onChange={(e) => setSparkExpires(e.target.value)}
            />
          </Field>
          <Field
            label="Spark Ads requested (UTC, optional)"
            htmlFor="c-spark-req"
            hint="When given, the whole validity must be 30 to 60 days."
          >
            <Input
              id="c-spark-req"
              type="datetime-local"
              value={sparkRequested}
              onChange={(e) => setSparkRequested(e.target.value)}
            />
          </Field>
          <div />
          <Field label="Partnership Ads code" htmlFor="c-meta">
            <Input
              id="c-meta"
              autoComplete="off"
              value={metaCode}
              onChange={(e) => setMetaCode(e.target.value)}
            />
          </Field>
          <Field label="Partnership Ads expires (UTC)" htmlFor="c-meta-exp">
            <Input
              id="c-meta-exp"
              type="datetime-local"
              value={metaExpires}
              onChange={(e) => setMetaExpires(e.target.value)}
            />
          </Field>
        </div>
      </ActionDialog>

      <ActionDialog
        open={revealing !== null}
        title={`Reveal the ${revealing?.kind === 'SPARK' ? 'Spark Ads' : 'Partnership Ads'} code`}
        description="The code is shown once, on this screen only. The reveal is written to the audit trail with your admin id."
        submitLabel="Reveal code"
        onClose={() => setRevealing(null)}
        onSubmit={async () => {
          if (!revealing) return null;
          const r = await adminApi<{ code: string }>(
            `/api/admin/resellers/videos/${revealing.video.id}/ad-code/reveal`,
            { method: 'POST', json: { kind: revealing.kind } }
          );
          if (!r.ok || !r.data) return r.error ?? 'Could not reveal the code';
          setRevealed(r.data.code);
          await reload();
          return null;
        }}
      >
        <p className="text-sm text-muted-foreground">
          {revealing?.video.title}
        </p>
      </ActionDialog>

      <ActionDialog
        open={revealed !== null}
        title="Authorization code"
        description="Copy it now. It is cleared from this page when you close this window."
        submitLabel="Close"
        onClose={closeRevealed}
        onSubmit={async () => null}
      >
        <code
          data-testid="revealed-ad-code"
          className="block break-all rounded border bg-muted px-3 py-2 font-mono text-sm"
        >
          {revealed}
        </code>
      </ActionDialog>

      <ActionDialog
        open={striking !== null}
        title={`Compliance strike: ${striking?.title ?? ''}`}
        description="Marks the video as a compliance strike and adds one to the reseller's strike count. This cannot be undone."
        submitLabel="Record strike"
        destructive
        submitDisabled={strikeReason.trim().length < 10}
        onClose={() => setStriking(null)}
        onSubmit={async () => {
          if (!striking) return null;
          const message = await patch({
            action: 'strike',
            videoId: striking.id,
            reason: strikeReason.trim(),
          });
          if (!message) setMessage('Strike recorded.');
          return message;
        }}
      >
        <Field
          label="Reason"
          htmlFor="s-reason"
          hint="At least 10 characters; it is kept in the audit trail."
        >
          <Textarea
            id="s-reason"
            value={strikeReason}
            onChange={(e) => setStrikeReason(e.target.value)}
          />
        </Field>
      </ActionDialog>
    </div>
  );
}

function emptyChecks(): Record<CheckKey, boolean> {
  return Object.fromEntries(CHECKS.map(([key]) => [key, false])) as Record<
    CheckKey,
    boolean
  >;
}
