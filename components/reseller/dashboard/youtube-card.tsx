'use client';

/**
 * Connect / Disconnect the reseller's YouTube channel (View Bonus v2 M3), shown only while the
 * feature is on. Read-only access; the card knows the channel title and nothing else. Connect is a
 * plain navigation to the portal route, which redirects to Google.
 *
 * The three links are required of every YouTube API client (Developer Policies III.A).
 */

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import type { LabelMap } from './labels';
import { labelOf } from './labels';
import type { YouTubeConnectionStatus } from './types';

const CONNECT_PATH = '/api/reseller/integrations/youtube/connect';
const DISCONNECT_PATH = '/api/reseller/integrations/youtube';

const RESULTS: LabelMap = {
  connected: [
    'reseller.youtube.result_connected',
    'Your YouTube channel is connected.',
  ],
  denied: [
    'reseller.youtube.result_denied',
    'You did not allow access, so nothing was connected.',
  ],
  scopes: [
    'reseller.youtube.result_scopes',
    'Please allow both read-only permissions so your views can be checked.',
  ],
  no_channel: [
    'reseller.youtube.result_no_channel',
    'That Google account has no YouTube channel.',
  ],
  invalid_state: [
    'reseller.youtube.result_failed',
    'The connection could not be completed. Please try again.',
  ],
  failed: [
    'reseller.youtube.result_failed',
    'The connection could not be completed. Please try again.',
  ],
};

const LINKS: Array<readonly [href: string, key: string, fallback: string]> = [
  [
    'https://www.youtube.com/t/terms',
    'reseller.youtube.terms',
    'YouTube Terms of Service',
  ],
  [
    'https://policies.google.com/privacy',
    'reseller.youtube.privacy',
    'Google Privacy Policy',
  ],
  [
    'https://security.google.com/settings/security/permissions',
    'reseller.youtube.permissions',
    'Google account permissions',
  ],
];

export function YouTubeCard({
  status,
  result,
  onChanged,
}: {
  status: YouTubeConnectionStatus;
  /** The `?youtube=` word of the return from Google, if any. */
  result: string | null;
  onChanged: () => void;
}): React.ReactElement {
  const { t } = useLocale();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const disconnect = async (): Promise<void> => {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch(DISCONNECT_PATH, {
        method: 'DELETE',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(String(response.status));
      onChanged();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-card p-5"
      data-testid="reseller-youtube-card"
    >
      <h2 className="text-lg font-semibold text-foreground">
        {t('reseller.youtube.title', 'YouTube channel')}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t(
          'reseller.youtube.description',
          'Connect the channel that publishes your Shorts so your organic views and audience countries can be checked directly with YouTube. Access is read-only. You still upload a screen recording with each claim.'
        )}
      </p>
      {result && RESULTS[result] ? (
        <p role="status" className="text-sm text-foreground">
          {labelOf(t, RESULTS, result)}
        </p>
      ) : null}
      {status.connected ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-foreground">
            {t(
              'reseller.youtube.connected',
              'Connected channel: {channel}'
            ).replace('{channel}', status.channelTitle ?? 'YouTube')}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void disconnect()}
          >
            {t('reseller.youtube.disconnect', 'Disconnect')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            {t('reseller.youtube.not_connected', 'No channel connected.')}
          </p>
          <Button asChild size="sm">
            {/* a full navigation: the route answers with a redirect to Google */}
            <a href={CONNECT_PATH}>
              {t('reseller.youtube.connect', 'Connect YouTube')}
            </a>
          </Button>
        </div>
      )}
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t(
            'reseller.youtube.disconnect_failed',
            'The channel could not be disconnected. Please try again.'
          )}
        </p>
      ) : null}
      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        {LINKS.map(([href, key, fallback]) => (
          <a
            key={href}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
          >
            {t(key, fallback)}
          </a>
        ))}
      </p>
    </section>
  );
}
