/**
 * Admin page `/admin/resellers/code-reports` (claim on redeem): each report with what the buyer
 * said, and Uphold / Dismiss for the open ones. `fetch` is stubbed.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import CodeReportsPage from '@/app/admin/resellers/code-reports/page';

const report = (over: Record<string, unknown> = {}) => ({
  id: 'rep-1',
  createdAt: '2026-12-26T01:00:00.000Z',
  kind: 'NOT_FOUND',
  status: 'OPEN',
  handle: 'TON',
  resellerId: null,
  codeLast4: null,
  enteredCode: 'DAVIN-TON-ZZZZ',
  sellerContact: '@fake-seller',
  channel: 'LINE',
  note: 'Paid yesterday',
  reporterEmail: 'buyer@example.test',
  decidedAt: null,
  ...over,
});

let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn(async (_url: string, init?: { method?: string }) => ({
    ok: true,
    status: 200,
    json: async () =>
      init?.method === 'PATCH'
        ? { ok: true }
        : {
            reports: [
              report(),
              report({
                id: 'rep-2',
                status: 'DISMISSED',
                sellerContact: '@old',
              }),
            ],
          },
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('code reports', () => {
  it('shows what the buyer reported', async () => {
    render(<CodeReportsPage />);
    expect(await screen.findByText('@fake-seller')).toBeInTheDocument();
    expect(screen.getAllByText('DAVIN-TON-ZZZZ')).toHaveLength(2);
    expect(screen.getAllByText('buyer@example.test').length).toBe(2);
    // only the open one can be decided
    expect(screen.getAllByRole('button', { name: 'Uphold' })).toHaveLength(1);
  });

  it('sends the decision and reloads', async () => {
    render(<CodeReportsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/resellers/code-reports/rep-1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ decision: 'DISMISSED' }),
        })
      )
    );
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(3));
  });
});
