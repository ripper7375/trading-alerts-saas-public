/**
 * The `/admin/sample-codes` page (M1), rendered against a stand-in for the admin API: counts and
 * the switched-off notice, issuing to "Me" and to a reseller with the cap, history actions, copying
 * a share link and revoking with a reason.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import SampleCodesAdminPage from '@/app/admin/sample-codes/page';

const CODE = 'FREE-DAVIN-ABCDEFGHJK';

const batch = {
  id: 'batch-1',
  batchNumber: 'FS-20261222-7Q4K',
  holderType: 'RESELLER',
  holderResellerId: 'res-1',
  holderLabel: 'TON',
  issuedByLabel: 'Davin',
  codeCount: 10,
  trialDays: 7,
  expiresAt: '2027-02-20T00:00:00.000Z',
  campaign: 'TikTok-Dec',
  note: null,
  createdAt: '2026-12-22T00:00:00.000Z',
  counts: { available: 7, redeemed: 3, expired: 0, revoked: 0 },
};

const codeRow = {
  id: 'code-1',
  sequenceLabel: 'FS-20261222-7Q4K-001',
  code: CODE,
  batchId: 'batch-1',
  holderType: 'ADMIN',
  holderResellerId: null,
  status: 'ACTIVE',
  trialDays: 7,
  expiresAt: '2027-02-20T00:00:00.000Z',
  handedOutAt: null,
  handedOutNote: null,
  redeemedAt: null,
  redeemerCountry: null,
  revokedAt: null,
  revokeReason: null,
};

const pagination = { page: 1, pageSize: 25, pages: 1, total: 1 };

const metrics = {
  issued: 10,
  available: 7,
  handedOut: 4,
  redeemed: 3,
  expired: 0,
  revoked: 0,
  redemptionRatePct: 30,
  converted: { d7: 0, d14: 1, d30: 2 },
  resellerRedeemed: 3,
  convertedSameReseller: { d7: 0, d14: 0, d30: 1 },
};

const ANSWERS: Record<string, unknown> = {
  '/api/admin/sample-codes/summary': {
    totals: metrics,
    byBatch: [
      {
        ...metrics,
        batchId: 'batch-1',
        batchNumber: 'FS-SUMMARY-BATCH',
        holderType: 'RESELLER',
        holderLabel: 'TON',
        campaign: 'TikTok-Dec',
        createdAt: '2026-12-22T00:00:00.000Z',
      },
    ],
    byHolder: [
      {
        ...metrics,
        holderType: 'RESELLER',
        holderResellerId: 'res-1',
        holderLabel: 'TON holder',
      },
      {
        ...metrics,
        convertedSameReseller: null,
        holderType: 'ADMIN',
        holderResellerId: null,
        holderLabel: 'Davin admin',
      },
    ],
    byCampaign: [{ ...metrics, campaign: null }],
  },
  '/api/admin/sample-codes/holders': {
    holders: [
      {
        resellerId: 'res-1',
        partnerHandle: 'TON',
        fullLegalName: 'Ton Example',
        outstanding: 47,
        cap: 50,
      },
    ],
    program: { enabled: false, envKillSwitch: false },
    limits: { maxBatchSize: 100, ttlDays: 60, trialDays: 7 },
  },
  '/api/admin/sample-codes/batches?page=1': {
    batches: [batch],
    pagination,
    totals: {
      issued: 10,
      available: 7,
      redeemed: 3,
      expired: 0,
      revoked: 0,
    },
  },
};

const fetchMock = jest.fn(
  async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    let body: unknown = ANSWERS[url];
    if (method === 'GET' && url.startsWith('/api/admin/sample-codes?')) {
      body = { codes: [codeRow], pagination };
    }
    if (method === 'POST' && url === '/api/admin/sample-codes/batches') {
      body = { ...batch, codeCount: 2, batchNumber: 'FS-20261222-AAAA' };
    }
    if (url.endsWith('/revoke')) body = { ...codeRow, status: 'REVOKED' };
    return { ok: true, status: 200, json: async () => body ?? {} };
  }
);

const sent = (method: string) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([url, init]) => [url, JSON.parse(init!.body ?? 'null')]);

const originalFetch = global.fetch;

beforeEach(() => {
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterAll(() => {
  global.fetch = originalFetch;
});

async function open(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<SampleCodesAdminPage />);
  await screen.findByText('Issue free sample codes');
  return user;
}

it('shows the basic counts and says the program is switched off', async () => {
  await open();
  await waitFor(() =>
    expect(screen.getByTestId('count-issued')).toHaveTextContent('10')
  );
  expect(screen.getByTestId('count-available')).toHaveTextContent('7');
  expect(screen.getByTestId('count-redeemed')).toHaveTextContent('3');
  expect(screen.getByText(/switched off/)).toBeInTheDocument();
});

it('issues to the signed-in admin by default', async () => {
  const user = await open();
  const count = screen.getByLabelText('Number of codes');
  await user.clear(count);
  await user.type(count, '2');
  await user.click(screen.getByRole('button', { name: 'Issue codes' }));

  await screen.findByText(/Issued 2 codes in batch FS-20261222-AAAA/);
  expect(sent('POST')).toEqual([
    [
      '/api/admin/sample-codes/batches',
      {
        holderType: 'ADMIN',
        count: 2,
        ttlDays: 60,
        campaign: '',
        note: '',
      },
    ],
  ]);
});

it("shows a reseller's room under the cap and blocks going over it", async () => {
  const user = await open();
  await user.selectOptions(screen.getByLabelText('Holder'), 'res-1');

  expect(
    screen.getByText('At most 3: 47 of 50 unused codes are outstanding.')
  ).toBeInTheDocument();
  const submit = screen.getByRole('button', { name: 'Issue codes' });
  expect(submit).toBeDisabled(); // the default of 5 is over the room of 3

  const count = screen.getByLabelText('Number of codes');
  await user.clear(count);
  await user.type(count, '3');
  await user.click(submit);
  await waitFor(() => expect(sent('POST')).toHaveLength(1));
  expect(sent('POST')[0]![1]).toMatchObject({
    holderType: 'RESELLER',
    resellerId: 'res-1',
    count: 3,
  });
});

it('lists batches with their counts and a CSV download link', async () => {
  const user = await open();
  await user.click(screen.getByRole('tab', { name: 'History' }));

  const row = (await screen.findByText('FS-20261222-7Q4K')).closest('tr')!;
  expect(within(row).getByText('TON')).toBeInTheDocument();
  expect(within(row).getByText('Davin')).toBeInTheDocument();
  expect(within(row).getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
    'href',
    '/api/admin/sample-codes/batches/batch-1/export'
  );
  expect(
    within(row).getByRole('button', { name: 'Revoke unused' })
  ).toBeEnabled();
});

it('copies the share link with the code after #, and revokes with a reason', async () => {
  const user = await open();
  const writeText = jest.spyOn(navigator.clipboard, 'writeText');
  await user.click(screen.getByRole('tab', { name: 'My codes' }));

  await user.click(await screen.findByRole('button', { name: 'Copy link' }));
  expect(writeText).toHaveBeenCalledWith(
    `${window.location.origin}/redeem#code=${CODE}`
  );
  expect(fetchMock.mock.calls.some(([url]) => url.includes('mine=1'))).toBe(
    true
  );

  await user.click(screen.getByRole('button', { name: 'Revoke' }));
  const dialog = await screen.findByRole('dialog');
  const confirm = within(dialog).getByRole('button', { name: 'Revoke' });
  expect(confirm).toBeDisabled();
  await user.type(
    within(dialog).getByLabelText('Reason (at least 10 characters)'),
    'posted in a public chat'
  );
  await user.click(confirm);

  await waitFor(() => expect(sent('POST')).toHaveLength(1));
  expect(sent('POST')[0]).toEqual([
    '/api/admin/sample-codes/code-1/revoke',
    { reason: 'posted in a public chat' },
  ]);
});

it('shows the funnel by holder, campaign or batch', async () => {
  const user = await open();
  expect(await screen.findByTestId('funnel-rate')).toHaveTextContent('30%');
  expect(screen.getByTestId('funnel-d7')).toHaveTextContent('0');
  expect(screen.getByTestId('funnel-d14')).toHaveTextContent('1');
  expect(screen.getByTestId('funnel-d30')).toHaveTextContent('2');
  expect(screen.getByTestId('funnel-same-reseller')).toHaveTextContent('1');

  const table = screen.getByRole('table', { name: 'Funnel by holder' });
  const reseller = within(table).getByText('TON holder').closest('tr')!;
  expect(within(reseller).getByText('0 / 0 / 1')).toBeInTheDocument();
  const admin = within(table).getByText('Davin admin').closest('tr')!;
  expect(within(admin).getByText('-')).toBeInTheDocument();

  const group = screen.getByLabelText('Group the funnel by');
  await user.selectOptions(group, 'campaign');
  expect(screen.getByText('No campaign')).toBeInTheDocument();
  await user.selectOptions(group, 'batch');
  expect(screen.getByText('FS-SUMMARY-BATCH')).toBeInTheDocument();
});
