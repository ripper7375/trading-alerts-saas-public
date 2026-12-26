/**
 * The reseller's "Reviews" tab: the published reviews, replying and reporting.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ReviewsTab } from '@/components/reseller/dashboard/reviews-tab';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

const review = (over: Record<string, unknown> = {}) => ({
  id: 'rev-1',
  authorDisplay: 'S***',
  authorCountry: 'TH',
  month: '2026-12',
  activated: true,
  rating: 2,
  body: 'Slow to pay',
  replyBody: null,
  reported: false,
  ...over,
});

let reviews: Array<Record<string, unknown>>;
let writeAnswer: { status: number; body: unknown };
const writes: Array<{ url: string; method: string; body: unknown }> = [];

beforeEach(() => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en-US');
  reviews = [review()];
  writes.length = 0;
  writeAnswer = { status: 200, body: review() };
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith('/api/reseller/reviews')) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    if (!init?.method || init.method === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          reviews,
          page: 1,
          totalPages: 1,
          ratingCount: 3,
          ratingAverage: 4.3,
        }),
      };
    }
    writes.push({
      url,
      method: init.method,
      body: JSON.parse(String(init.body)),
    });
    return {
      ok: writeAnswer.status === 200,
      status: writeAnswer.status,
      json: async () => writeAnswer.body,
    };
  }) as unknown as typeof fetch;
});

afterEach(() => window.localStorage.clear());

const mount = () =>
  render(
    <LocaleProvider>
      <ReviewsTab />
    </LocaleProvider>
  );

describe('ReviewsTab', () => {
  it('shows the rating and each review', async () => {
    mount();
    expect(await screen.findByText('Slow to pay')).toBeInTheDocument();
    expect(screen.getByText('Your rating')).toBeInTheDocument();
    expect(screen.getByText('Rating 4.3/5 · Reviews: 3')).toBeInTheDocument();
    expect(screen.getByLabelText('2 out of 5 stars')).toBeInTheDocument();
    expect(screen.getByText('S***')).toBeInTheDocument();
  });

  it('saves a reply', async () => {
    writeAnswer = {
      status: 200,
      body: review({ replyBody: 'Sorry about that' }),
    };
    mount();
    const box = await screen.findByLabelText('Reply');
    expect(box).toHaveAttribute('maxLength', '500');
    expect(screen.queryByRole('button', { name: 'Remove reply' })).toBeNull();
    fireEvent.change(box, { target: { value: 'Sorry about that' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save reply' }));
    expect(
      await screen.findByRole('button', { name: 'Remove reply' })
    ).toBeInTheDocument();
    expect(writes).toEqual([
      {
        url: '/api/reseller/reviews/rev-1/reply',
        method: 'PUT',
        body: { body: 'Sorry about that' },
      },
    ]);
  });

  it('removes a reply', async () => {
    reviews = [review({ replyBody: 'Hi' })];
    mount();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove reply' })
    );
    await waitFor(() => expect(writes[0]?.body).toEqual({ body: null }));
  });

  it('explains a refused reply', async () => {
    writeAnswer = { status: 422, body: { code: 'REPLY_HAS_CONTACT' } };
    mount();
    fireEvent.change(await screen.findByLabelText('Reply'), {
      target: { value: 'LINE: tony' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save reply' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Replies cannot contain links, phone numbers, e-mail addresses or chat handles.'
    );
  });

  it('reports with one of the four reasons', async () => {
    writeAnswer = { status: 200, body: review({ reported: true }) };
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Report' }));
    const reason = screen.getByLabelText('Reason');
    expect(
      Array.from(reason.querySelectorAll('option')).map((o) => o.textContent)
    ).toEqual([
      'Personal data',
      'Abuse',
      'Not about this reseller',
      'Provably false',
    ]);
    fireEvent.change(reason, { target: { value: 'FAKE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(
      await screen.findByText('Reported, being checked')
    ).toBeInTheDocument();
    expect(writes).toEqual([
      {
        url: '/api/reseller/reviews/rev-1/report',
        method: 'POST',
        body: { reason: 'FAKE', note: null },
      },
    ]);
    expect(screen.queryByRole('button', { name: 'Report' })).toBeNull();
  });

  it('says when there are none', async () => {
    reviews = [];
    mount();
    expect(await screen.findByText('No reviews yet')).toBeInTheDocument();
  });
});
