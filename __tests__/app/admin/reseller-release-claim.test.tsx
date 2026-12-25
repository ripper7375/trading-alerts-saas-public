/**
 * Admin codes tab (claim on redeem): a registered code is marked, and its registration can be
 * released with a reason. `fetch` is stubbed.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { CodesTab } from '@/app/admin/resellers/[id]/_tabs/codes';

const code = (over: Record<string, unknown> = {}) => ({
  id: 'code-1',
  code: 'DAVIN-TON-ABCDEFGHJK',
  sequenceLabel: 'TON-001',
  contractId: 'c1',
  status: 'PENDING_PAYMENT',
  durationDays: 30,
  pendingExpiresAt: '2027-01-01T00:00:00.000Z',
  soldReportedAt: null,
  settlementId: null,
  redeemedAt: null,
  claimedAt: '2026-12-26T01:00:00.000Z',
  ...over,
});

let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn(async (_url: string, init?: { method?: string }) => ({
    ok: true,
    status: 200,
    json: async () =>
      init?.method === 'POST'
        ? { ok: true }
        : {
            codes: [
              code(),
              code({ id: 'code-2', sequenceLabel: 'TON-002', claimedAt: null }),
            ],
            pagination: { page: 1, pages: 1, total: 2 },
          },
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

it('marks the registered code and releases it with a reason', async () => {
  render(
    <CodesTab resellerId="res-1" contracts={[]} reload={async () => {}} />
  );

  expect(await screen.findByText(/Buyer waiting since/)).toBeInTheDocument();
  const buttons = screen.getAllByRole('button', { name: 'Release claim' });
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]!);
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'wrong account' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Release' }));

  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/resellers/codes/code-1/release-claim',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ reason: 'wrong account' }),
      })
    )
  );
});
