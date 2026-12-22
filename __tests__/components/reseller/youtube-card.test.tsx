/**
 * View Bonus v2 M3: the portal's YouTube card. Connect is a plain link to the portal route,
 * Disconnect is a DELETE, the three links YouTube requires are shown, and nothing beyond the channel
 * title is rendered.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { YouTubeCard } from '@/components/reseller/dashboard/youtube-card';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({ t: (_key: string, fallback?: string) => fallback ?? '' }),
}));

const onChanged = jest.fn();
beforeEach(() => jest.clearAllMocks());

const card = (
  connected: boolean,
  result: string | null = null
): ReturnType<typeof render> =>
  render(
    <YouTubeCard
      status={{ connected, channelTitle: connected ? 'My channel' : null }}
      result={result}
      onChanged={onChanged}
    />
  );

it('offers Connect as a navigation to the portal route', () => {
  card(false);
  expect(screen.getByRole('link', { name: 'Connect YouTube' })).toHaveAttribute(
    'href',
    '/api/reseller/integrations/youtube/connect'
  );
  expect(screen.getByText('No channel connected.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
});

it('shows the channel title and disconnects with a DELETE', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true }) as never;
  card(true);
  expect(screen.getByText('Connected channel: My channel')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(global.fetch).toHaveBeenCalledWith(
    '/api/reseller/integrations/youtube',
    { method: 'DELETE', cache: 'no-store' }
  );
});

it('says so when the channel could not be disconnected', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false }) as never;
  card(true);
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'could not be disconnected'
  );
  expect(onChanged).not.toHaveBeenCalled();
});

it('words the return from Google and ignores a word it does not know', () => {
  const view = card(false, 'scopes');
  expect(screen.getByRole('status')).toHaveTextContent(
    'both read-only permissions'
  );
  view.unmount();
  card(false, '<script>');
  expect(screen.queryByRole('status')).toBeNull();
});

it('links the YouTube terms, the Google privacy policy and the permissions page', () => {
  card(false);
  for (const href of [
    'https://www.youtube.com/t/terms',
    'https://policies.google.com/privacy',
    'https://security.google.com/settings/security/permissions',
  ]) {
    expect(
      screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    ).toContain(href);
  }
});
