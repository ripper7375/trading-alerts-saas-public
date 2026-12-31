/**
 * Admin page `/admin/resellers/problem-cases`: the appeal queue, the decision, the buyer's slip and
 * the debt. `fetch` is stubbed.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import ProblemCasesPage from '@/app/admin/resellers/problem-cases/page';

const problem = (over: Record<string, unknown> = {}) => ({
  id: 'case-1',
  kind: 'LOCKED',
  status: 'APPEALED',
  openedAt: '2027-01-05T01:00:00.000Z',
  appealFrom: '2027-01-07T03:00:00.000Z',
  appealedAt: '2027-01-08T03:00:00.000Z',
  appealMessage: 'I paid and it is still locked',
  handle: 'TON',
  resellerId: 'res-1',
  codeLast4: 'GHJK',
  buyerEmail: 'buyer@example.test',
  earlierCases: 2,
  hasSlip: true,
  decisionReason: null,
  replacementCode: null,
  replacementRedeemedAt: null,
  debtUsd: null,
  debtSettledAt: null,
  ...over,
});

const granted = problem({
  id: 'case-2',
  status: 'GRANTED',
  appealMessage: null,
  replacementCode: 'DTR-AB2CD3EF4G',
  debtUsd: '19.50',
});

let fetchMock: jest.Mock;
let openMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () =>
      url.endsWith('/slip')
        ? { url: 'https://signed.test/slip' }
        : url === '/api/admin/resellers/problem-cases'
          ? { cases: [problem(), granted] }
          : { ok: true },
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
  openMock = jest.fn();
  window.open = openMock as unknown as typeof window.open;
});

const sent = (path: string) =>
  fetchMock.mock.calls.find((call) => call[0] === path)?.[1] as {
    method?: string;
    body?: string;
  };

const API = '/api/admin/resellers/problem-cases';

describe('problem cases', () => {
  it("shows the appeal with the buyer's words and history", async () => {
    render(<ProblemCasesPage />);
    expect(
      await screen.findByText('I paid and it is still locked')
    ).toBeInTheDocument();
    expect(screen.getAllByText('buyer@example.test')).toHaveLength(2);
    expect(screen.getAllByText(/2 earlier/)).toHaveLength(2);
    // only the appealed case can be decided
    expect(screen.getAllByRole('button', { name: 'Accept' })).toHaveLength(1);
    expect(screen.getByText('DTR-AB2CD3EF4G')).toBeInTheDocument();
    expect(screen.getByText(/19\.50/)).toBeInTheDocument();
  });

  it('accepts with the reseller owing, unless unticked', async () => {
    render(<ProblemCasesPage />);
    const owes = await screen.findByRole('checkbox', {
      name: 'The reseller owes for this code',
    });
    expect(owes).toBeChecked();
    fireEvent.click(owes);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() =>
      expect(sent(`${API}/case-1`)).toMatchObject({
        method: 'PATCH',
        body: JSON.stringify({
          decision: 'GRANT',
          reason: '',
          resellerLiable: false,
        }),
      })
    );
  });

  it('rejects only with a reason', async () => {
    render(<ProblemCasesPage />);
    const reject = await screen.findByRole('button', { name: 'Reject' });
    expect(reject).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reason shown to the buyer'), {
      target: { value: 'Wrong seller on the slip' },
    });
    fireEvent.click(reject);
    await waitFor(() =>
      expect(sent(`${API}/case-1`)).toMatchObject({
        method: 'PATCH',
        body: JSON.stringify({
          decision: 'REJECT',
          reason: 'Wrong seller on the slip',
          resellerLiable: true,
        }),
      })
    );
  });

  it('opens the slip in a new tab', async () => {
    render(<ProblemCasesPage />);
    fireEvent.click(
      (await screen.findAllByRole('button', { name: 'View slip' }))[0]!
    );
    await waitFor(() =>
      expect(openMock).toHaveBeenCalledWith(
        'https://signed.test/slip',
        '_blank',
        'noopener,noreferrer'
      )
    );
  });

  it('marks a debt paid', async () => {
    render(<ProblemCasesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Debt paid' }));
    await waitFor(() =>
      expect(sent(`${API}/case-2/debt-settled`)).toMatchObject({
        method: 'POST',
      })
    );
  });
});
