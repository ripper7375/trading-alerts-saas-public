'use client';

/**
 * The screen-recording claim of a `VIDEO_RECORDING` contract (View Bonus v2 M2): the file goes
 * straight from the browser to private storage with a presigned PUT (with a progress bar), then the
 * claim is filed with the upload's id. No views and no date are typed.
 *
 * The checks here (type, size, length) only save a wasted upload; the server checks the file itself.
 */

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import {
  EVIDENCE_DURATION_TARGET_SECONDS,
  EVIDENCE_DURATION_TOLERANCE_SECONDS,
  EVIDENCE_VIDEO_CONTENT_TYPES,
  MAX_EVIDENCE_VIDEO_BYTES,
  type EvidenceVideoContentType,
} from '@/lib/reseller/evidence-config';

import { portalPost, type PortalVideo } from './types';

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground';

const MAX_MB = Math.floor(MAX_EVIDENCE_VIDEO_BYTES / (1024 * 1024));

const TYPE_BY_EXTENSION: Record<string, EvidenceVideoContentType> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
};

/** The type to declare: the browser's, else by extension (some phones give a .mov no type). */
export function videoTypeOf(file: File): EvidenceVideoContentType | null {
  if ((EVIDENCE_VIDEO_CONTENT_TYPES as readonly string[]).includes(file.type)) {
    return file.type as EvidenceVideoContentType;
  }
  if (file.type !== '') return null;
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  return TYPE_BY_EXTENSION[extension] ?? null;
}

/** The clip length in seconds, or null when this browser cannot read it (never blocks then). */
function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof URL.createObjectURL !== 'function') {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const done = (value: number | null): void => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 3_000);
    video.preload = 'metadata';
    video.onloadedmetadata = () =>
      done(Number.isFinite(video.duration) ? video.duration : null);
    video.onerror = () => done(null);
    video.src = url;
  });
}

/** PUT with upload progress (fetch has none). Resolves false on any failure. */
function putWithProgress(
  url: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (percent: number) => void
): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.floor((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    xhr.send(file);
  });
}

interface UploadTicket {
  uploadId: string;
  url: string;
  headers: Record<string, string>;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'uploading'; percent: number }
  | { kind: 'checking' };

export function VideoClaimForm({
  video,
  onChanged,
}: {
  video: PortalVideo;
  onChanged: () => void;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const busy = phase.kind !== 'idle';

  const fileError = (): string =>
    t(
      'reseller.bonus.error_video_file',
      'The recording must be an MP4, MOV or WebM video of up to {mb} MB.'
    ).replace('{mb}', String(MAX_MB));

  const messageFor = (code: string | undefined): string => {
    switch (code) {
      case 'FILE_TOO_LARGE':
      case 'NOT_A_VIDEO':
      case 'INVALID_INPUT':
        return fileError();
      case 'DUPLICATE_ANALYTICS_SCREENSHOT':
        return t(
          'reseller.bonus.error_video_duplicate',
          'That recording was already used for another claim.'
        );
      case 'VIDEO_EVIDENCE_DISABLED':
        return t(
          'reseller.bonus.error_video_off',
          'Recording upload is not available yet. Please try again later.'
        );
      case 'BONUS_CLAIM_WINDOW_EXPIRED':
        return t(
          'reseller.bonus.error_window',
          'The claim period for this video has ended.'
        );
      case 'BONUS_CONTRACT_CAP_REACHED':
        return t(
          'reseller.bonus.cap_full',
          'This contract has reached its limit of bonus videos.'
        );
      case 'UPLOAD_INCOMPLETE':
      case 'UPLOAD_SIZE_MISMATCH':
        return t(
          'reseller.bonus.error_video_upload',
          'The upload did not finish. Check your connection and try again.'
        );
      default:
        return t(
          'reseller.bonus.error_generic',
          'The claim could not be submitted. Check the form and try again.'
        );
    }
  };

  const fail = (message: string): void => {
    setPhase({ kind: 'idle' });
    setError(message);
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!file || busy) return;
    setError(null);
    const contentType = videoTypeOf(file);
    if (!contentType || file.size > MAX_EVIDENCE_VIDEO_BYTES) {
      fail(fileError());
      return;
    }
    setPhase({ kind: 'uploading', percent: 0 });
    const duration = await readDuration(file);
    if (
      duration !== null &&
      (duration < EVIDENCE_DURATION_TOLERANCE_SECONDS.min ||
        duration > EVIDENCE_DURATION_TOLERANCE_SECONDS.max)
    ) {
      fail(
        t(
          'reseller.bonus.error_video_length',
          'The recording should be {min} to {max} seconds long.'
        )
          .replace('{min}', String(EVIDENCE_DURATION_TARGET_SECONDS.min))
          .replace('{max}', String(EVIDENCE_DURATION_TARGET_SECONDS.max))
      );
      return;
    }

    const base = `/api/reseller/videos/${encodeURIComponent(video.id)}/bonus-claim`;
    const ticket = await portalPost<UploadTicket>(`${base}/upload-url`, {
      contentType,
      bytes: file.size,
    });
    if (!ticket.ok) {
      fail(messageFor(ticket.data.code));
      return;
    }
    const uploaded = await putWithProgress(
      ticket.data.url,
      file,
      ticket.data.headers,
      (percent) => setPhase({ kind: 'uploading', percent })
    );
    if (!uploaded) {
      fail(messageFor('UPLOAD_INCOMPLETE'));
      return;
    }
    setPhase({ kind: 'checking' });
    const claim = await portalPost(base, { uploadId: ticket.data.uploadId });
    if (!claim.ok) {
      fail(messageFor(claim.data.code));
      return;
    }
    setPhase({ kind: 'idle' });
    setFile(null);
    onChanged();
  };

  return (
    <form
      onSubmit={submit}
      className="space-y-2"
      data-testid="reseller-video-claim-form"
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
      <p className="text-sm text-muted-foreground">
        {t(
          'reseller.bonus.video_help',
          'Record one continuous take of about {min} to {max} seconds on your phone: open your post’s analytics in the app, refresh the page, and show the views and the audience countries.'
        )
          .replace('{min}', String(EVIDENCE_DURATION_TARGET_SECONDS.min))
          .replace('{max}', String(EVIDENCE_DURATION_TARGET_SECONDS.max))}
      </p>
      <label className="block space-y-1 text-sm">
        <span className="text-muted-foreground">
          {t(
            'reseller.bonus.video_file',
            'Screen recording (MP4, MOV or WebM, up to {mb} MB)'
          ).replace('{mb}', String(MAX_MB))}
        </span>
        <input
          className={inputClass}
          required
          type="file"
          accept={`${EVIDENCE_VIDEO_CONTENT_TYPES.join(',')},.mp4,.mov,.webm`}
          disabled={busy}
          onChange={(e) => {
            setError(null);
            setFile(e.target.files?.[0] ?? null);
          }}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        {t(
          'reseller.bonus.video_privacy',
          'Your recording is checked by an automated AI service (Google Gemini, paid tier, not used to train its models) and by our team. It is deleted 90 days after the decision.'
        )}
      </p>
      {phase.kind === 'uploading' ? (
        <div className="space-y-1">
          <progress
            className="w-full"
            max={100}
            value={phase.percent}
            aria-label={t('reseller.bonus.video_progress', 'Upload progress')}
          />
          <p className="text-sm text-muted-foreground" role="status">
            {t('reseller.bonus.video_uploading', 'Uploading: {pct}%').replace(
              '{pct}',
              String(phase.percent)
            )}
          </p>
        </div>
      ) : null}
      {phase.kind === 'checking' ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t('reseller.bonus.video_checking', 'Checking your recording…')}
        </p>
      ) : null}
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
