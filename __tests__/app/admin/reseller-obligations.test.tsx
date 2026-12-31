/**
 * Admin page `/admin/resellers/obligations`: what each reseller owes DavinTrade. `fetch` is stubbed.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import ObligationsPage from '@/app/admin/resellers/obligations/page';

const reseller = {
  resellerId: 'res-1',
  partnerHandle: 'TON',
  fullName: 'Ton Legal',
  status: 'ACTIVE',
  outstandingUsd: '19.50',
  unpaidCount: 1,
  openCaseCount: 2,
  settledUsd: '0.00',
  debts: [
    {
      caseId: 'c1',
      codeLast4: 'GHJK',
      amountUsd: '19.50',
      decidedAt: '2027-01-09T00:00:00.000Z',
      settledAt: null,
    },
  ],
};

let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () =>
      url === '/api/admin/resellers/obligations'
        ? { resellers: [reseller] }
        : { ok: true },
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('reseller obligations', () => {
  it('shows who owes, how much, and the open cases', async () => {
    render(<ObligationsPage />);
    expect(await screen.findByText('@TON')).toBeInTheDocument();
    expect(screen.getByText('Ton Legal')).toBeInTheDocument();
    expect(screen.getAllByText('$19.50').length).toBeGreaterThan(0);
    expect(screen.getByText('2 open cases')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '@TON' })).toHaveAttribute(
      'href',
      '/admin/resellers/res-1'
    );
  });

  it('marks a debt paid and reloads', async () => {
    render(<ObligationsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark paid' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/resellers/problem-cases/c1/debt-settled',
        expect.objectContaining({ method: 'POST' })
      )
    );
    await waitFor(() => expect(fetchMock.mock.calls.length).toBe(3));
  });
});

describe('a debt recorded by mistake', () => {
  it('can be cancelled', async () => {
    render(<ObligationsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel debt' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/resellers/problem-cases/c1/debt-waived',
        expect.objectContaining({ method: 'POST' })
      )
    );
  });
});
