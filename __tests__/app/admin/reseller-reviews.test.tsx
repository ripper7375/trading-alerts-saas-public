/**
 * Admin page `/admin/resellers/reviews`: the held, reported and hidden queues and their actions.
 * `fetch` is stubbed.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import ReviewsPage from '@/app/admin/resellers/reviews/page';

const review = (over: Record<string, unknown> = {}) => ({
  id: 'rev-1',
  partnerHandle: 'TONY',
  rating: 1,
  body: 'He sold my code twice',
  status: 'HELD',
  authorEmail: 'buyer@example.test',
  reportReason: null,
  reportNote: null,
  hiddenReason: null,
  hiddenNote: null,
  createdAt: '2026-12-26T01:00:00.000Z',
  failedCode: { answer: 'USED', codeStatus: 'REDEEMED', accounts: 5 },
  ...over,
});

let fetchMock: jest.Mock;
let queues: Record<string, unknown[]>;

beforeEach(() => {
  queues = {
    HELD: [review()],
    REPORTED: [
      review({
        id: 'rev-2',
        status: 'PUBLISHED',
        failedCode: null,
        reportReason: 'ABUSE',
        reportNote: 'insults',
      }),
    ],
    HIDDEN: [
      review({
        id: 'rev-3',
        status: 'HIDDEN',
        failedCode: null,
        hiddenReason: 'FAKE',
        hiddenNote: 'no purchase',
      }),
    ],
  };
  fetchMock = jest.fn(async (url: string, init?: { method?: string }) => {
    const filter =
      new URL(url, 'http://x').searchParams.get('filter') ?? 'HELD';
    return {
      ok: true,
      status: 200,
      json: async () =>
        init?.method === 'PATCH'
          ? { ok: true }
          : { reviews: queues[filter], open: 2 },
    };
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

const patched = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'PATCH')
    .map(([url, init]) => [url, JSON.parse(init.body)]);

describe('review moderation', () => {
  it('shows a held review with what the admin needs', async () => {
    render(<ReviewsPage />);
    expect(
      await screen.findByText('He sold my code twice')
    ).toBeInTheDocument();
    expect(screen.getByText('@TONY')).toBeInTheDocument();
    expect(screen.getByText('buyer@example.test')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Code did not work: USED, now REDEEMED, tried by 5 accounts'
      )
    ).toBeInTheDocument();
  });

  it('says "1 account" for a code only one customer tried', async () => {
    queues['HELD'] = [
      review({
        failedCode: { answer: 'USED', codeStatus: 'REDEEMED', accounts: 1 },
      }),
    ];
    render(<ReviewsPage />);
    expect(
      await screen.findByText(
        'Code did not work: USED, now REDEEMED, tried by 1 account'
      )
    ).toBeInTheDocument();
  });

  it('approves', async () => {
    render(<ReviewsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(patched()).toEqual([
        ['/api/admin/resellers/reviews/rev-1', { action: 'APPROVE' }],
      ])
    );
  });

  it('hides only with a reason and a note', async () => {
    render(<ReviewsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hide' }));
    const confirm = screen.getByRole('button', { name: 'Hide review' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'FAKE' },
    });
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'No purchase behind it' },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(patched()).toEqual([
        [
          '/api/admin/resellers/reviews/rev-1',
          { action: 'HIDE', reason: 'FAKE', note: 'No purchase behind it' },
        ],
      ])
    );
  });

  it('dismisses a report, and restores a hidden review', async () => {
    render(<ReviewsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reported' }));
    expect(await screen.findByText(/insults/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss report' }));
    await waitFor(() => expect(patched()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Hidden' }));
    expect(await screen.findByText(/no purchase/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() =>
      expect(patched()).toEqual([
        ['/api/admin/resellers/reviews/rev-2', { action: 'DISMISS_REPORT' }],
        ['/api/admin/resellers/reviews/rev-3', { action: 'RESTORE' }],
      ])
    );
  });
});
