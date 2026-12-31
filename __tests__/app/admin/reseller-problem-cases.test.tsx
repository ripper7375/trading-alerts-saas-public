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
  codeStatus: 'PENDING_PAYMENT',
  codeUsedByOther: false,
  buyerCodes: [],
  otherLockedCodes: [],
  reopenedAt: null,
  closedByLast4: null,
  slipSharedWith: 0,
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
          cancelOtherCodes: true,
        }),
      })
    );
  });

  it('rejects only with a reason', async () => {
    render(<ProblemCasesPage />);
    const reject = await screen.findByRole('button', { name: 'Reject' });
    expect(reject).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Reason, shown if you reject'), {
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
          cancelOtherCodes: true,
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

describe('facts for the decision', () => {
  const show = (over: Record<string, unknown>) => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () =>
        url === API ? { cases: [problem(over)] } : { ok: true },
    }));
    render(<ProblemCasesPage />);
  };

  it('ticks "owes" for a code that does not exist too, and says why to look', async () => {
    show({ kind: 'NOT_FOUND' });
    expect(
      await screen.findByRole('checkbox', {
        name: 'The reseller owes for this code',
      })
    ).toBeChecked();
    expect(
      screen.getByText(
        'This code is not in our system. Check that the slip names this reseller, or untick.'
      )
    ).toBeInTheDocument();
  });

  it('offers to cancel the other locked codes the buyer holds', async () => {
    show({ otherLockedCodes: ['MNPQ'] });
    const cancel = await screen.findByRole('checkbox', {
      name: 'Also cancel their other locked codes (...MNPQ)',
    });
    expect(cancel).toBeChecked();
    fireEvent.click(cancel);
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    await waitFor(() =>
      expect(sent(`${API}/case-1`)?.body).toContain('"cancelOtherCodes":false')
    );
  });

  it('shows the code now, their codes, a reopening and a shared slip', async () => {
    show({
      codeStatus: 'REDEEMED',
      codeUsedByOther: true,
      buyerCodes: [{ codeLast4: 'WXYZ', status: 'REDEEMED' }],
      reopenedAt: '2027-01-08T00:00:00.000Z',
      closedByLast4: 'WXYZ',
      slipSharedWith: 2,
    });
    expect(
      await screen.findByText(/Code now: REDEEMED, used by another account/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Their codes from this reseller: \.\.\.WXYZ REDEEMED/)
    ).toBeInTheDocument();
    expect(screen.getByText(/Reopened by the buyer/)).toBeInTheDocument();
    expect(
      screen.getByText('The same slip image is on 2 other cases.')
    ).toBeInTheDocument();
  });

  it('cancels a debt recorded by mistake', async () => {
    show({ status: 'GRANTED', appealMessage: null, debtUsd: '19.50' });
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel debt' }));
    await waitFor(() =>
      expect(sent(`${API}/case-1/debt-waived`)).toMatchObject({
        method: 'POST',
      })
    );
  });
});
