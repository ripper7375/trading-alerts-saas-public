/**
 * WP-B3: the admin review page. The rules are enforced server-side; the page
 * shows what an admin needs to match a payment (expected payee and amount, the
 * slip) and sends exactly what the admin typed.
 */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import AdminTransfersPage from '@/app/admin/payments/transfers/page';

const mockFetch = jest.fn();
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

const ROW = {
  id: 'ord-1',
  reference: 'DT23456789AB',
  email: 'buyer@example.com',
  planType: 'FOUR_MONTH',
  status: 'PENDING_REVIEW',
  amountThb: 3325,
  amountReceivedThb: null,
  payeeNameShown: 'Payee Name',
  hasSlip: true,
  submittedAt: '2026-12-15T09:05:00.000Z',
  bankReference: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch as unknown as typeof fetch;
  window.confirm = jest.fn(() => true);
  mockFetch.mockResolvedValue(reply(200, { transfers: [ROW] }));
});

const row = async () =>
  (await screen.findByText('DT23456789AB')).closest('li')!;

it('shows what to match: amount, payee, buyer and a link to the slip', async () => {
  render(<AdminTransfersPage />);
  const item = within(await row());
  expect(item.getByText(/3,325/)).toBeInTheDocument();
  expect(item.getByText(/Payee Name/)).toBeInTheDocument();
  expect(item.getByText(/buyer@example.com/)).toBeInTheDocument();
  expect(item.getByRole('link', { name: 'View slip' })).toHaveAttribute(
    'href',
    '/api/admin/transfers/ord-1/slip'
  );
  expect(mockFetch).toHaveBeenCalledWith(
    '/api/admin/transfers?status=PENDING_REVIEW',
    expect.anything()
  );
});

it('offers the CSV export', async () => {
  render(<AdminTransfersPage />);
  await row();
  expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
    'href',
    '/api/admin/transfers/export'
  );
});

it('sends the bank reference, amount and transfer time on approve', async () => {
  render(<AdminTransfersPage />);
  const item = within(await row());
  fireEvent.change(item.getByLabelText('Bank reference'), {
    target: { value: 'BK-9' },
  });
  fireEvent.change(item.getByLabelText('Amount received (THB)'), {
    target: { value: '3400' },
  });
  fireEvent.change(item.getByLabelText('Transferred at'), {
    target: { value: '2026-12-15T16:00' },
  });
  mockFetch
    .mockResolvedValueOnce(
      reply(200, {
        periodEndsAt: '2027-04-15T00:00:00.000Z',
        bonusMonths: 0,
        differenceThb: 75,
      })
    )
    .mockResolvedValueOnce(reply(200, { transfers: [] }));
  fireEvent.click(item.getByRole('button', { name: 'Approve' }));

  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('75')
  );
  const [url, init] = mockFetch.mock.calls[1]!;
  expect(url).toBe('/api/admin/transfers/ord-1/approve');
  expect(JSON.parse(init.body)).toEqual({
    bankReference: 'BK-9',
    amountReceivedThb: 3400,
    transferredAt: new Date('2026-12-15T16:00').toISOString(),
  });
});

it('shows the refusal code when the server refuses', async () => {
  render(<AdminTransfersPage />);
  const item = within(await row());
  fireEvent.change(item.getByLabelText('Bank reference'), {
    target: { value: 'BK-9' },
  });
  fireEvent.change(item.getByLabelText('Transferred at'), {
    target: { value: '2026-12-15T16:00' },
  });
  mockFetch.mockResolvedValueOnce(reply(422, { code: 'UNDERPAID' }));
  fireEvent.click(item.getByRole('button', { name: 'Approve' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('UNDERPAID');
});

it('rejects with the typed reason', async () => {
  render(<AdminTransfersPage />);
  const item = within(await row());
  fireEvent.change(item.getByLabelText('Reason for rejecting'), {
    target: { value: 'Wrong amount' },
  });
  mockFetch
    .mockResolvedValueOnce(reply(200, { ok: true }))
    .mockResolvedValueOnce(reply(200, { transfers: [] }));
  fireEvent.click(item.getByRole('button', { name: 'Reject' }));
  await waitFor(() =>
    expect(mockFetch.mock.calls[1]![0]).toBe(
      '/api/admin/transfers/ord-1/reject'
    )
  );
  expect(JSON.parse(mockFetch.mock.calls[1]![1].body)).toEqual({
    reason: 'Wrong amount',
  });
});

it('asks before a refund, and does nothing when the admin says no', async () => {
  mockFetch.mockResolvedValue(
    reply(200, { transfers: [{ ...ROW, status: 'APPROVED' }] })
  );
  window.confirm = jest.fn(() => false);
  render(<AdminTransfersPage />);
  const item = within(await row());
  expect(item.queryByRole('button', { name: 'Approve' })).toBeNull();
  fireEvent.click(item.getByRole('button', { name: 'Record refund' }));
  expect(window.confirm).toHaveBeenCalled();
  expect(mockFetch).toHaveBeenCalledTimes(1);
});
