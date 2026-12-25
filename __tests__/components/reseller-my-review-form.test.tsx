/**
 * The customer's own review on a partner's reviews page: one state per situation.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { MyReviewForm } from '@/components/reseller/directory/my-review-form';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useRouter: () => ({ refresh: mockRefresh }),
}));

const open = { allowed: true, maxStars: 5, held: false, review: null };
const review = (over: Record<string, unknown> = {}) => ({
  rating: 4,
  body: 'Fast',
  status: 'PUBLISHED',
  replyBody: null,
  updatedAt: '2026-12-26T00:00:00.000Z',
  ...over,
});

let state: unknown;
let status = 200;
const writes: Array<{ method: string; url: string; body?: unknown }> = [];
let writeAnswer: { status: number; body: unknown };

beforeEach(() => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en-US');
  state = open;
  status = 200;
  writes.length = 0;
  writeAnswer = { status: 200, body: review() };
  mockRefresh.mockReset();
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    if (!url.startsWith('/api/reseller/reviews/mine')) {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    const method = init?.method ?? 'GET';
    if (method === 'GET') {
      return { ok: status === 200, status, json: async () => state };
    }
    writes.push({
      method,
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return {
      ok: writeAnswer.status === 200,
      status: writeAnswer.status,
      json: async () => writeAnswer.body,
    };
  }) as unknown as typeof fetch;
});

afterEach(() => {
  window.localStorage.clear();
  jest.restoreAllMocks();
});

const mount = (listed = true) =>
  render(
    <LocaleProvider>
      <MyReviewForm handle="TONY" listed={listed} />
    </LocaleProvider>
  );

const heading = () => screen.findByText('Rate this reseller');
const star = (n: number) =>
  screen.getByRole('radio', { name: `${n} out of 5 stars` });
const comment = () => screen.getByRole('textbox');
const publish = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Publish review' }));

describe('MyReviewForm', () => {
  it('offers five stars as one labelled radio group and an optional comment', async () => {
    mount();
    await heading();
    expect(
      screen.getByRole('group', { name: 'Your rating' })
    ).toBeInTheDocument();
    for (const n of [1, 2, 3, 4, 5]) {
      expect(star(n)).toBeEnabled();
      expect(star(n)).toHaveAttribute('name', 'rating');
    }
    fireEvent.click(star(5));
    expect(comment()).toHaveAccessibleName('Comment (optional)');
    expect(comment()).toHaveAttribute('maxLength', '500');
    expect(
      screen.getByText(
        'Your rating, comment, shortened name, country and the month are public. The reseller can read and reply.'
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete my review' })
    ).toBeNull();
  });

  it('requires a comment for 1 to 3 stars and sends nothing without it', async () => {
    mount();
    await heading();
    fireEvent.click(star(2));
    expect(comment()).toHaveAccessibleName('Comment (required)');
    expect(
      screen.getByText('Tell other buyers why, in at least 10 characters.')
    ).toBeInTheDocument();
    publish();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tell other buyers why, in at least 10 characters.'
    );
    expect(writes).toEqual([]);
  });

  it('publishes, says so and refreshes the list', async () => {
    mount();
    await heading();
    fireEvent.click(star(4));
    fireEvent.change(comment(), { target: { value: 'Fast' } });
    publish();
    expect(
      await screen.findByText('Your review is published.')
    ).toBeInTheDocument();
    expect(writes).toEqual([
      {
        method: 'PUT',
        url: '/api/reseller/reviews/mine',
        body: { handle: 'TONY', rating: 4, body: 'Fast' },
      },
    ]);
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('explains a review that rests on a failed code and disables 4 and 5 stars', async () => {
    state = { allowed: true, maxStars: 3, held: true, review: null };
    mount();
    await heading();
    expect(
      screen.getByText(
        'Your code from this reseller could not be used, so you can give up to 3 stars. We check your review before it is published.'
      )
    ).toBeInTheDocument();
    expect(star(3)).toBeEnabled();
    expect(star(4)).toBeDisabled();
    expect(star(5)).toBeDisabled();
  });

  it('explains the cap of an inactive pass', async () => {
    state = { allowed: true, maxStars: 3, held: false, review: null };
    mount();
    await heading();
    expect(
      screen.getByText(
        'Your PRO pass is not active, so you can give up to 3 stars. You can change this after activation.'
      )
    ).toBeInTheDocument();
    expect(star(4)).toBeDisabled();
  });

  it.each([
    ['HELD', 'Your review is waiting for our check.'],
    ['HIDDEN', 'This review was removed from the directory.'],
  ])('says a %s review is so', async (reviewStatus, text) => {
    state = { ...open, review: review({ status: reviewStatus }) };
    mount();
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('starts from the review already written', async () => {
    state = { ...open, review: review() };
    mount();
    await heading();
    expect(star(4)).toBeChecked();
    expect(comment()).toHaveValue('Fast');
  });

  it('asks before deleting', async () => {
    state = { ...open, review: review() };
    writeAnswer = { status: 200, body: { ok: true } };
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    mount();
    await heading();
    const remove = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Delete my review' }));
    remove();
    expect(confirm).toHaveBeenCalled();
    expect(writes).toEqual([]);
    confirm.mockReturnValue(true);
    remove();
    await waitFor(() =>
      expect(writes).toEqual([
        {
          method: 'DELETE',
          url: '/api/reseller/reviews/mine?handle=TONY',
          body: undefined,
        },
      ])
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Delete my review' })
      ).toBeNull()
    );
  });

  it('tells a customer who is too early when they can rate', async () => {
    state = {
      allowed: false,
      reason: 'TOO_EARLY',
      openFrom: '2026-12-28T03:00:00.000Z',
      review: null,
    };
    mount();
    expect(
      await screen.findByText(
        /You can rate this reseller once your PRO pass is active, or if your reseller has not paid by .*2026/
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('tells a customer whose payment is being checked', async () => {
    state = {
      allowed: false,
      reason: 'TOO_EARLY',
      openFrom: null,
      review: null,
    };
    mount();
    expect(
      await screen.findByText(
        "You can rate this reseller after your reseller's payment is checked."
      )
    ).toBeInTheDocument();
  });

  it('tells anyone else who may rate, and lets a released claim delete only', async () => {
    state = {
      allowed: false,
      reason: 'NOT_A_BUYER',
      openFrom: null,
      review: review(),
    };
    mount();
    expect(
      await screen.findByText(
        'Only customers who used a code from this reseller can rate them.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Delete my review' })
    ).toBeInTheDocument();
  });

  it('warns that an unlisted reseller will not show it yet', async () => {
    mount(false);
    await heading();
    expect(
      screen.getByText(
        'Your review will appear only while this reseller is an authorized, listed partner.'
      )
    ).toBeInTheDocument();
  });

  it('asks a signed-out visitor to sign in and come back', async () => {
    status = 401;
    mount();
    const link = await screen.findByRole('link', {
      name: 'Used a code from this reseller? Sign in to rate them.',
    });
    expect(link).toHaveAttribute(
      'href',
      '/login?callbackUrl=%2Freseller%2Fdirectory%2FTONY'
    );
  });

  it('shows nothing while reviews are off', async () => {
    status = 404;
    const { container } = mount();
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it.each([
    [429, 'Too many tries. Please wait a while.'],
    [500, 'Something went wrong. Please try again.'],
  ])('says so when saving answers %i', async (code, text) => {
    writeAnswer = { status: code, body: {} };
    mount();
    await heading();
    fireEvent.click(star(5));
    publish();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });
});
