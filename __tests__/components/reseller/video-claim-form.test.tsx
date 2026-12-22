/**
 * The screen-recording claim form (View Bonus v2 M2): upload URL, direct PUT with progress, then
 * the claim with the upload id only; no views or date are typed; a bad file never leaves the page.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { VideoClaimForm } from '@/components/reseller/dashboard/video-claim-form';
import type { PortalVideo } from '@/components/reseller/dashboard/types';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

const video = {
  id: 'vid-1',
  title: 'My post',
  claimClosesAt: null,
  claimEvidenceMode: 'VIDEO_RECORDING',
} as unknown as PortalVideo;

const puts: Array<{ url: string; headers: Record<string, string> }> = [];
let putStatus = 200;
class FakeXhr {
  status = 0;
  upload: { onprogress?: (e: unknown) => void } = {};
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  private headers: Record<string, string> = {};
  private url = '';
  open(_method: string, url: string) {
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send() {
    puts.push({ url: this.url, headers: this.headers });
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 2 });
    this.status = putStatus;
    setTimeout(() => this.onload?.(), 0);
  }
}

const reply = (data: object, status = 200) =>
  Promise.resolve({
    ok: status < 300,
    status,
    json: async () => data,
  } as Response);

const posts: Array<{ url: string; body: unknown }> = [];
let answers: Array<() => Promise<Response>> = [];
const realXhr = global.XMLHttpRequest;
const onChanged = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  posts.length = 0;
  puts.length = 0;
  putStatus = 200;
  answers = [
    () =>
      reply(
        {
          uploadId: 'up-1',
          url: 'https://r2.example/put',
          headers: { 'Content-Type': 'video/mp4', 'If-None-Match': '*' },
        },
        201
      ),
    () => reply({ claim: { id: 'clm-1' } }, 201),
  ];
  localStorage.setItem(LOCALE_STORAGE_KEY, 'en-US');
  global.fetch = jest.fn((url: string, init?: RequestInit) => {
    if (!String(url).startsWith('/api/reseller/')) return reply({});
    posts.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return (answers.shift() ?? (() => reply({}, 500)))();
  }) as unknown as typeof fetch;
  global.XMLHttpRequest = FakeXhr as unknown as typeof XMLHttpRequest;
  // jsdom has no object URLs: the length check is then skipped, as in an old browser
  URL.createObjectURL = undefined as unknown as typeof URL.createObjectURL;
});
afterAll(() => {
  global.XMLHttpRequest = realXhr;
});

const show = () =>
  render(
    <LocaleProvider>
      <VideoClaimForm video={video} onChanged={onChanged} />
    </LocaleProvider>
  );

const choose = (file: File) => {
  const input = document.querySelector(
    'input[type="file"]'
  ) as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.submit(screen.getByTestId('reseller-video-claim-form'));
};
const mp4 = () => new File(['abcd'], 'walk.mp4', { type: 'video/mp4' });

it('asks for no views and no date', () => {
  show();
  expect(document.querySelectorAll('input')).toHaveLength(1);
  expect(screen.getByText(/about 5 to 15 seconds/)).toBeInTheDocument();
  expect(screen.getByText(/Google Gemini, paid tier/)).toBeInTheDocument();
});

it('PUTs straight to storage with the signed headers, then files the claim with the upload id only', async () => {
  show();
  choose(mp4());

  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(posts).toEqual([
    {
      url: '/api/reseller/videos/vid-1/bonus-claim/upload-url',
      body: { contentType: 'video/mp4', bytes: 4 },
    },
    {
      url: '/api/reseller/videos/vid-1/bonus-claim',
      body: { uploadId: 'up-1' },
    },
  ]);
  expect(puts).toEqual([
    {
      url: 'https://r2.example/put',
      headers: { 'Content-Type': 'video/mp4', 'If-None-Match': '*' },
    },
  ]);
});

it('declares a .mov the browser gave no type as QuickTime', async () => {
  show();
  choose(new File(['abcd'], 'IMG_1.MOV', { type: '' }));
  await waitFor(() => expect(posts.length).toBeGreaterThan(0));
  expect(posts[0]?.body).toEqual({ contentType: 'video/quicktime', bytes: 4 });
});

it('keeps a wrong type on the page', async () => {
  show();
  choose(new File(['x'], 'shot.png', { type: 'image/png' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'MP4, MOV or WebM'
  );
  expect(posts).toEqual([]);
});

it('does not file a claim when the PUT fails', async () => {
  putStatus = 403;
  show();
  choose(mp4());
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The upload did not finish'
  );
  expect(posts).toHaveLength(1);
  expect(onChanged).not.toHaveBeenCalled();
});

it.each([
  ['VIDEO_EVIDENCE_DISABLED', 'not available yet'],
  ['DUPLICATE_ANALYTICS_SCREENSHOT', 'already used'],
])('explains %s', async (code, text) => {
  answers = [() => reply({ code }, 409)];
  show();
  choose(mp4());
  expect(await screen.findByRole('alert')).toHaveTextContent(text);
});
