/**
 * "Paid at (UTC)" on the settlement confirm dialog: the typed value is a UTC time, never the
 * browser's local time.
 *
 * The browser here is a Bangkok one whatever zone the test machine is in: `Date` reads a string
 * without a zone as UTC+7, which is what `new Date('2026-12-01T02:00')` does there. Read that way,
 * 02:00 on 1 December becomes 19:00 on 30 November and the sale lands in the wrong month.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('@/app/admin/disbursement/batches/payout-step-up', () => ({
  PAYOUT_STEP_UP_HEADER: 'X-Payout-Step-Up',
  isStepUpCode: (v: string) => /^\d{6}$/.test(v),
  requestPayoutStepUp: jest.fn().mockResolvedValue('step-up-token'),
  PayoutStepUpCodeField: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <input
      aria-label="Authenticator code"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { SettlementsTab } from '@/app/admin/resellers/[id]/_tabs/settlements';
import { utcInputToIso } from '@/app/admin/resellers/_lib/api';
import type { SettlementDto } from '@/app/admin/resellers/_lib/types';

const RealDate = Date;
const NO_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/;

class BangkokDate extends RealDate {
  constructor(...args: unknown[]) {
    const [first] = args;
    const read =
      args.length === 1 && typeof first === 'string' && NO_ZONE.test(first)
        ? [`${first}+07:00`]
        : args;
    super(...(read as [string]));
  }
}

const settlement: SettlementDto = {
  id: 'set-1',
  reference: 'RS23456789AB',
  contractId: 'con-1',
  paymentMethod: 'WISE',
  externalTransactionRef: 'WISE-1',
  codeCount: 2,
  unitWholesalePriceUsd: '8.00',
  totalAmountUsd: '16.00',
  amountReceivedUsd: null,
  status: 'PENDING_VERIFICATION',
  needsReviewReason: null,
  hasSlip: false,
  slipPurged: false,
  paidAt: null,
  rejectReason: null,
  refundReason: null,
  createdAt: '2026-12-01T01:00:00.000Z',
};

const mockFetch = jest.fn();
const reload = jest.fn().mockResolvedValue(undefined);

beforeAll(() => {
  global.Date = BangkokDate as DateConstructor;
});
afterAll(() => {
  global.Date = RealDate;
});
beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({}),
  });
  global.fetch = mockFetch as unknown as typeof fetch;
});

function openConfirm(): HTMLInputElement {
  render(
    <SettlementsTab
      resellerId="res-1"
      contracts={[]}
      settlements={[settlement]}
      reload={reload}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & unlock' }));
  return screen.getByLabelText('Paid at (UTC)') as HTMLInputElement;
}

async function submitAndReadPaidAt(): Promise<string> {
  fireEvent.change(screen.getByLabelText('Authenticator code'), {
    target: { value: '123456' },
  });
  const buttons = screen.getAllByRole('button', { name: 'Confirm & unlock' });
  fireEvent.click(buttons[buttons.length - 1]!);
  await waitFor(() => expect(mockFetch).toHaveBeenCalled());
  const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
  expect(url).toBe('/api/admin/resellers/settlements/set-1/confirm');
  return (JSON.parse(init.body as string) as { paidAt: string }).paidAt;
}

it('the simulated browser would shift a zoneless time back a month', () => {
  expect(new Date('2026-12-01T02:00').toISOString()).toBe(
    '2026-11-30T19:00:00.000Z'
  );
});

it.each([
  ['2026-12-01T02:00', '2026-12-01T02:00:00.000Z'],
  ['2026-12-31T23:59', '2026-12-31T23:59:00.000Z'],
  ['2027-01-01T00:00:30', '2027-01-01T00:00:30.000Z'],
])('utcInputToIso reads %s as UTC', (typed, expected) => {
  expect(utcInputToIso(typed)).toBe(expected);
});

it('sends 02:00 on 1 December as typed, and shows the Bangkok time beside it', async () => {
  const input = openConfirm();
  fireEvent.change(input, { target: { value: '2026-12-01T02:00' } });

  expect(
    screen.getByText(/In Bangkok this is 2026-12-01 09:00/)
  ).toBeInTheDocument();
  expect(await submitAndReadPaidAt()).toBe('2026-12-01T02:00:00.000Z');
});

it('starts at the current UTC time and sends it unshifted', async () => {
  const before = new Date().toISOString().slice(0, 16);
  const input = openConfirm();
  const shown = input.value;
  const after = new Date().toISOString().slice(0, 16);

  expect(shown >= before && shown <= after).toBe(true);
  expect(await submitAndReadPaidAt()).toBe(`${shown}:00.000Z`);
});
