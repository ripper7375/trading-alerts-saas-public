/**
 * `/admin/resellers/[id]`, the "Free samples" tab (M5): this reseller's batches and codes only, and
 * an issue button that issues to this reseller.
 */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SamplesTab } from '@/app/admin/resellers/[id]/_tabs/samples';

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
const pagination = { page: 1, pageSize: 25, pages: 1, total: 1 };
const holder = (resellerId: string, partnerHandle: string) => ({
  resellerId,
  partnerHandle,
  fullLegalName: `${partnerHandle} Example`,
  outstanding: 0,
  cap: 50,
});

let holders = [holder('res-1', 'TON'), holder('res-2', 'BEE')];

const fetchMock = jest.fn(
  async (url: string, init?: { method?: string; body?: string }) => {
    let body: unknown = {};
    if (url === '/api/admin/sample-codes/holders') {
      body = {
        holders,
        program: { enabled: true, envKillSwitch: false },
        limits: { maxBatchSize: 100, ttlDays: 60, trialDays: 7 },
      };
    } else if (url.startsWith('/api/admin/sample-codes/batches?')) {
      body = { batches: [batch], pagination, totals: {} };
    } else if (url.startsWith('/api/admin/sample-codes?')) {
      body = { codes: [], pagination: { ...pagination, total: 0 } };
    } else if (init?.method === 'POST') {
      body = { ...batch, codeCount: 5 };
    }
    return { ok: true, status: 200, json: async () => body };
  }
);

const originalFetch = global.fetch;
beforeEach(() => {
  fetchMock.mockClear();
  holders = [holder('res-1', 'TON'), holder('res-2', 'BEE')];
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => {
  global.fetch = originalFetch;
});

const urls = () => fetchMock.mock.calls.map(([url]) => url);

it("reads this reseller's batches only", async () => {
  render(<SamplesTab resellerId="res-1" />);
  await screen.findByText('FS-20261222-7Q4K');
  expect(urls()).toContain(
    '/api/admin/sample-codes/batches?page=1&resellerId=res-1'
  );
});

it('keeps the code list on this reseller, with no holder to switch to', async () => {
  const user = userEvent.setup();
  render(<SamplesTab resellerId="res-1" />);
  await user.click(await screen.findByRole('button', { name: 'View codes' }));

  await waitFor(() =>
    expect(urls()).toContain(
      '/api/admin/sample-codes?page=1&resellerId=res-1&batchId=batch-1'
    )
  );
  expect(screen.queryByLabelText('Filter codes by holder')).toBeNull();
});

it('issues to this reseller from the issue button', async () => {
  const user = userEvent.setup();
  render(<SamplesTab resellerId="res-1" />);
  await user.click(
    await screen.findByRole('button', { name: 'Issue free samples' })
  );
  await user.click(screen.getByRole('button', { name: 'Issue codes' }));

  await waitFor(() => {
    const post = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST');
    expect(JSON.parse(post![1]!.body!)).toMatchObject({
      holderType: 'RESELLER',
      resellerId: 'res-1',
    });
  });
  expect(screen.queryByRole('option', { name: 'Me' })).toBeNull();
  expect(screen.queryByRole('option', { name: /BEE/ })).toBeNull();
});

it('says why a reseller who cannot be issued codes has no issue button', async () => {
  holders = [holder('res-2', 'BEE')];
  render(<SamplesTab resellerId="res-1" />);
  await screen.findByText(/cannot be issued free samples right now/);
  expect(
    screen.queryByRole('button', { name: 'Issue free samples' })
  ).toBeNull();
});
