/**
 * Milestone 6b admin page `/admin/resellers/crypto-ledger`: upload, summary cards, links to the
 * matched settlement / bonus claim, filters and the CSV link. `fetch` is stubbed.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import CryptoLedgerPage from '@/app/admin/resellers/crypto-ledger/page';

jest.mock('@/app/admin/disbursement/batches/payout-step-up', () => ({
  PAYOUT_STEP_UP_HEADER: 'X-Payout-Step-Up',
  requestPayoutStepUp: jest.fn(),
  PayoutStepUpCodeField: () => null,
  isStepUpCode: () => true,
}));

const total = (thb: string, count = 1) => ({
  count,
  usd: '10.00',
  thb,
  withoutThb: 0,
});
const base = {
  txDate: '2026-12-18T20:15:00.000Z',
  coin: 'USDT',
  amount: '100',
  transactionFee: null,
  address: 'TCompany',
  sourceAddress: 'TSender',
  status: 'Completed',
  valueThb: '3450.50',
  feeValueThb: null,
  matchNote: null,
  uploadedAt: '2026-12-20T00:00:00.000Z',
};

const LIST = {
  entries: [
    {
      ...base,
      id: 'e1',
      direction: 'DEPOSIT',
      txid: 'a'.repeat(64),
      matchStatus: 'MATCHED_SETTLEMENT',
      match: {
        resellerId: 'res-1',
        partnerHandle: 'TON',
        settlement: {
          id: 's1',
          reference: 'RSAAA',
          status: 'PENDING_VERIFICATION',
        },
        bonusClaim: null,
      },
    },
    {
      ...base,
      id: 'e2',
      direction: 'WITHDRAWAL',
      txid: 'b'.repeat(64),
      matchStatus: 'NEEDS_REVIEW',
      matchNote: 'Destination is not the payout wallet of the reseller',
      match: {
        resellerId: 'res-1',
        partnerHandle: 'TON',
        settlement: null,
        bonusClaim: { id: 'c1', status: 'PAID' },
      },
    },
  ],
  pagination: { page: 1, pageSize: 25, total: 2, pages: 1 },
  totals: {
    davintrade: { deposit: total('3450.50'), withdrawal: total('0.00', 0) },
    needsReview: { deposit: total('0.00', 0), withdrawal: total('862.00') },
    personal: { deposit: total('900000.00'), withdrawal: total('0.00', 0) },
  },
};

const fetchMock = jest.fn();

// jest.setup.js installs undici's FormData, which does not take a jsdom File
class CapturedForm extends Map<string, unknown> {}
const originalFormData = global.FormData;
beforeAll(() => {
  global.FormData = CapturedForm as unknown as typeof FormData;
});
afterAll(() => {
  global.FormData = originalFormData;
});

const answer = (body: unknown, ok = true, status = 200) => ({
  ok,
  status,
  json: async () => body,
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => answer(LIST));
  global.fetch = fetchMock as unknown as typeof fetch;
});

it('shows the split totals and links each match to where it is completed', async () => {
  render(<CryptoLedgerPage />);
  expect(
    await screen.findByRole('link', { name: /Settlement RSAAA/ })
  ).toHaveAttribute('href', '/admin/resellers/res-1?tab=settlements');
  expect(screen.getByRole('link', { name: /Bonus claim/ })).toHaveAttribute(
    'href',
    '/admin/resellers/res-1?tab=bonuses'
  );
  expect(screen.getByText('DavinTrade Matched THB')).toBeInTheDocument();
  expect(screen.getByText('Personal Unmatched THB')).toBeInTheDocument();
  expect(screen.getByText('900,000.00 THB')).toBeInTheDocument();
  expect(screen.getByText(/not the payout wallet/)).toBeInTheDocument();
  expect(screen.getAllByText('2026-12-19 03:15')).toHaveLength(2);
});

it('uploads a file with its direction and reports what changed', async () => {
  render(<CryptoLedgerPage />);
  await screen.findByRole('link', { name: /Settlement RSAAA/ });
  fetchMock.mockImplementation(async (url: string) =>
    String(url).endsWith('/import')
      ? answer({
          direction: 'WITHDRAWAL',
          rowsInFile: 3,
          inserted: 2,
          alreadyStored: 1,
          skippedRows: 4,
          conflictingTxids: ['c'.repeat(64)],
          matching: { matchedSettlement: 0, matchedBonus: 1, needsReview: 0 },
        })
      : answer(LIST)
  );

  fireEvent.change(screen.getByLabelText('Withdrawal .xlsx'), {
    target: { files: [new File(['x'], 'w.xlsx')] },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Upload withdrawal file' })
  );

  expect(await screen.findByRole('status')).toHaveTextContent(
    '2 new rows, 1 already stored'
  );
  expect(screen.getByRole('status')).toHaveTextContent('4 rows without');
  expect(screen.getByRole('status')).toHaveTextContent('1 bonus payout');
  expect(screen.getByRole('status')).toHaveTextContent('c'.repeat(64));
  const [, init] = fetchMock.mock.calls.find(([url]) =>
    String(url).endsWith('/import')
  ) as [string, { body: CapturedForm }];
  expect(init.body.get('direction')).toBe('WITHDRAWAL');
  expect((init.body.get('file') as File).name).toBe('w.xlsx');
});

it('shows why a file was refused', async () => {
  render(<CryptoLedgerPage />);
  await screen.findByRole('link', { name: /Settlement RSAAA/ });
  fetchMock.mockImplementation(async (url: string) =>
    String(url).endsWith('/import')
      ? answer(
          {
            error: 'Row 5 is not the header of a Binance TH export',
            code: 'WRONG_HEADERS',
          },
          false,
          422
        )
      : answer(LIST)
  );
  fireEvent.change(screen.getByLabelText('Deposit .xlsx'), {
    target: { files: [new File(['x'], 'd.xlsx')] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Upload deposit file' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Row 5 is not the header'
  );
});

it('sends the filters to the list and to the CSV link', async () => {
  render(<CryptoLedgerPage />);
  await screen.findByRole('link', { name: /Settlement RSAAA/ });
  fireEvent.change(screen.getByLabelText('Match'), {
    target: { value: 'NEEDS_REVIEW' },
  });
  fireEvent.change(screen.getByLabelText('From (UTC+7)'), {
    target: { value: '2026-12-01' },
  });
  await waitFor(() =>
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe(
      '/api/admin/resellers/crypto-ledger?matchStatus=NEEDS_REVIEW&from=2026-12-01&page=1'
    )
  );
  expect(
    screen.getByRole('link', { name: 'Export Reconciled CSV' })
  ).toHaveAttribute(
    'href',
    '/api/admin/resellers/crypto-ledger?matchStatus=NEEDS_REVIEW&from=2026-12-01&format=csv'
  );
});
