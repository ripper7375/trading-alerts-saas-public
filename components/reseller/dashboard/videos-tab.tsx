'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import {
  CHECK_LABELS,
  PLATFORM_LABELS,
  VIDEO_STATUS_LABELS,
  labelOf,
} from './labels';
import { portalPost, type DashboardData, type PortalVideo } from './types';

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground';

/** Refusals of a published link (`lib/reseller/video-ops.ts`). */
const LINK_ERRORS = [
  'PUBLISHED_URL_HOST_NOT_ALLOWED',
  'PUBLISHED_URL_NOT_CANONICAL',
  'DUPLICATE_PUBLISHED_POST',
];

/** A `datetime-local` value as an ISO instant (the browser's local time). */
const toIso = (value: string): string => new Date(value).toISOString();

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <label className="block space-y-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function SubmitDraft({
  platforms,
  onChanged,
}: {
  /** The platforms the reseller's contract covers. */
  platforms: string[];
  onChanged: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const [platform, setPlatform] = useState(platforms[0] ?? 'TIKTOK');
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [draftUrl, setDraftUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const reply = await portalPost('/api/reseller/videos', {
      platform,
      title,
      draftUrl,
      ...(caption.trim() ? { captionText: caption } : {}),
    });
    setBusy(false);
    if (reply.ok) {
      setTitle('');
      setCaption('');
      setDraftUrl('');
      onChanged();
    } else {
      setError(
        t(
          'reseller.videos.error',
          'This could not be saved. Check the form and try again.'
        )
      );
    }
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-lg border border-border bg-card p-5"
      data-testid="reseller-video-form"
    >
      <h2 className="text-lg font-semibold text-foreground">
        {t('reseller.videos.submit_title', 'Submit a draft video')}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('reseller.videos.platform', 'Platform')}>
          <select
            className={inputClass}
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          >
            {Object.keys(PLATFORM_LABELS)
              .filter((p) => platforms.includes(p))
              .map((p) => (
                <option key={p} value={p}>
                  {labelOf(t, PLATFORM_LABELS, p)}
                </option>
              ))}
          </select>
        </Field>
        <Field label={t('reseller.videos.title_label', 'Title')}>
          <input
            className={inputClass}
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
      </div>
      <Field label={t('reseller.videos.draft_link', 'Draft link (https://)')}>
        <input
          className={inputClass}
          required
          type="url"
          pattern="https://.*"
          value={draftUrl}
          onChange={(e) => setDraftUrl(e.target.value)}
        />
      </Field>
      <Field label={t('reseller.videos.caption', 'Caption (optional)')}>
        <textarea
          className={inputClass}
          rows={3}
          maxLength={5000}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={busy}>
        {t('reseller.videos.submit_button', 'Submit for review')}
      </Button>
    </form>
  );
}

function PublishForm({
  video,
  onChanged,
}: {
  video: PortalVideo;
  onChanged: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const [url, setUrl] = useState('');
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const reply = await portalPost('/api/reseller/videos', {
      action: 'publish',
      videoId: video.id,
      publishedUrl: url,
      publishedAt: toIso(when),
    });
    setBusy(false);
    if (reply.ok) onChanged();
    else {
      setError(
        LINK_ERRORS.includes(reply.data.code ?? '')
          ? t(
              'reseller.videos.error_link',
              'Paste the full link of the post on the platform of this video (not a short or share link). One post can be used only once.'
            )
          : t(
              'reseller.videos.error',
              'This could not be saved. Check the form and try again.'
            )
      );
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2 border-t border-border pt-3">
      <Field
        label={t('reseller.videos.published_link', 'Published link (https://)')}
      >
        <input
          className={inputClass}
          required
          type="url"
          pattern="https://.*"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </Field>
      <Field label={t('reseller.videos.published_on', 'Published on')}>
        <input
          className={inputClass}
          required
          type="datetime-local"
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
      </Field>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="sm" disabled={busy}>
        {t('reseller.videos.publish_button', 'Record publication')}
      </Button>
    </form>
  );
}

function AdCodeForm({
  video,
  onChanged,
}: {
  video: PortalVideo;
  onChanged: () => void;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const [spark, setSpark] = useState('');
  const [sparkExpiry, setSparkExpiry] = useState('');
  const [meta, setMeta] = useState('');
  const [metaExpiry, setMetaExpiry] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const reply = await portalPost('/api/reseller/videos', {
      action: 'set_ad_codes',
      videoId: video.id,
      ...(spark
        ? { sparkAdsAuthCode: spark, sparkAdsExpiresAt: toIso(sparkExpiry) }
        : {}),
      ...(meta
        ? {
            metaPartnershipCode: meta,
            metaPartnershipExpiresAt: toIso(metaExpiry),
          }
        : {}),
    });
    setBusy(false);
    if (reply.ok) {
      // A code is never kept on screen once it has been sent.
      setSpark('');
      setMeta('');
      onChanged();
    } else {
      setError(
        t(
          'reseller.videos.ad_error',
          'The code could not be saved. Check the code and its expiry date (30 to 60 days).'
        )
      );
    }
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-2 border-t border-border pt-3"
      autoComplete="off"
    >
      <p className="text-sm font-medium text-foreground">
        {t('reseller.videos.ads_title', 'Spark Ads and Partnership Ads codes')}
      </p>
      {video.hasSparkAdsCode && video.sparkAdsExpiresAt ? (
        <p className="text-sm text-muted-foreground">
          {t(
            'reseller.videos.spark_on_file',
            'Spark Ads code on file until {date}'
          ).replace('{date}', formatDate(video.sparkAdsExpiresAt))}
        </p>
      ) : null}
      {video.hasMetaPartnershipCode && video.metaPartnershipExpiresAt ? (
        <p className="text-sm text-muted-foreground">
          {t(
            'reseller.videos.meta_on_file',
            'Partnership Ads code on file until {date}'
          ).replace('{date}', formatDate(video.metaPartnershipExpiresAt))}
        </p>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <Field
          label={t(
            'reseller.videos.spark_code',
            'Spark Ads authorization code'
          )}
        >
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            minLength={6}
            maxLength={500}
            value={spark}
            onChange={(e) => setSpark(e.target.value)}
          />
        </Field>
        <Field
          label={t('reseller.videos.spark_expiry', 'Spark Ads code expires on')}
        >
          <input
            className={inputClass}
            type="datetime-local"
            required={spark !== ''}
            value={sparkExpiry}
            onChange={(e) => setSparkExpiry(e.target.value)}
          />
        </Field>
        <Field label={t('reseller.videos.meta_code', 'Partnership Ads code')}>
          <input
            className={inputClass}
            type="password"
            autoComplete="off"
            minLength={6}
            maxLength={500}
            value={meta}
            onChange={(e) => setMeta(e.target.value)}
          />
        </Field>
        <Field
          label={t(
            'reseller.videos.meta_expiry',
            'Partnership Ads code expires on'
          )}
        >
          <input
            className={inputClass}
            type="datetime-local"
            required={meta !== ''}
            value={metaExpiry}
            onChange={(e) => setMetaExpiry(e.target.value)}
          />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'reseller.videos.ads_note',
          'Codes are stored encrypted and are never shown again.'
        )}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button
        type="submit"
        size="sm"
        disabled={busy || (spark === '' && meta === '')}
      >
        {t('reseller.videos.ads_button', 'Save code securely')}
      </Button>
    </form>
  );
}

export function VideosTab({
  data,
  onChanged,
}: {
  data: DashboardData;
  onChanged: () => void;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const canSubmit = data.contract?.status === 'ACTIVE';

  return (
    <div className="space-y-6">
      {canSubmit ? (
        <SubmitDraft
          platforms={data.contract?.allowedPlatforms ?? []}
          onChanged={onChanged}
        />
      ) : null}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-foreground">
          {t('reseller.videos.title', 'Your videos')}
        </h2>
        {data.videos.length === 0 ? (
          <p className="text-muted-foreground">
            {t('reseller.videos.empty', 'No videos yet.')}
          </p>
        ) : (
          data.videos.map((video) => (
            <article
              key={video.id}
              className="space-y-3 rounded-lg border border-border bg-card p-5"
              data-testid="reseller-video"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-foreground">
                    {video.title}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {labelOf(t, PLATFORM_LABELS, video.platform)} -{' '}
                    {formatDate(video.createdAt)}
                  </p>
                </div>
                <span className="rounded-full bg-muted px-3 py-1 text-sm">
                  {labelOf(t, VIDEO_STATUS_LABELS, video.status)}
                </span>
              </div>
              <div>
                <p className="mb-1 text-sm font-medium text-foreground">
                  {t('reseller.videos.checklist', 'Compliance checklist')}
                </p>
                <ul className="grid gap-1 text-sm sm:grid-cols-2">
                  {CHECK_LABELS.map(([key, [labelKey, fallback]]) => {
                    const passed =
                      video.checks[key as keyof typeof video.checks];
                    return (
                      <li key={key} className="flex items-center gap-2">
                        <span aria-hidden="true">{passed ? '✓' : '○'}</span>
                        <span
                          className={
                            passed ? 'text-foreground' : 'text-muted-foreground'
                          }
                        >
                          {t(labelKey, fallback)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
              {video.reviewNotes ? (
                <p className="rounded-md bg-muted p-3 text-sm">
                  <span className="font-medium">
                    {t('reseller.videos.notes', 'Reviewer notes')}:{' '}
                  </span>
                  {video.reviewNotes}
                </p>
              ) : null}
              {video.publishedUrl ? (
                <p className="text-sm">
                  <a
                    className="underline"
                    href={video.publishedUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                  >
                    {video.publishedUrl}
                  </a>
                </p>
              ) : null}
              {video.status === 'APPROVED' && video.prePublishApproved ? (
                <PublishForm video={video} onChanged={onChanged} />
              ) : null}
              {video.status === 'APPROVED' || video.status === 'PUBLISHED' ? (
                <AdCodeForm video={video} onChanged={onChanged} />
              ) : null}
            </article>
          ))
        )}
      </section>
    </div>
  );
}
