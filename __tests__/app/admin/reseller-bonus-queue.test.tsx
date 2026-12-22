/**
 * `/admin/resellers/bonus-queue` (View Bonus v2 M2): batch approval sends exactly the figures shown
 * for the selected GREEN claims, with an Idempotency-Key, one authenticator code and the bot-check
 * confirmation; a 504 reloads the queue instead of retrying.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import BonusQueuePage from '@/app/admin/resellers/bonus-queue/page';

jest.mock('@/app/admin/disbursement/batches/payout-step-up', () => ({
  PAYOUT_STEP_UP_HEADER: 'X-Payout-Step-Up',
  requestPayoutStepUp: jest.fn().mockResolvedValue('step-up-token'),
  isStepUpCode: (code: string) => code.length === 6,
  PayoutStepUpCodeField: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (v: string) => void;
  }) => (
    <input
      aria-label="code"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const item = {
  claimId: 'clm-1',
  resellerId: 'res-1',
  partnerHandle: 'TONY',
  contractNumber: 'DT-1',
  videoTitle: 'Gold recap',
  platform: 'TIKTOK',
  publishedUrl: null,
  status: 'SUBMITTED',
  createdAt: '2027-02-16T09:00:00.000Z',
  evidenceType: 'VIDEO',
  hasEvidence: true,
  bonusGeoMode: 'VIEWS_AND_GEO',
  minGeoSharePct: '60.00',
  ratePer1kUsd: '1.50',
  capUsd: '20.00',
  reportedOrganicViews: null,
  lane: 'GREEN',
  ai: {
    status: 'DONE',
    attempts: 1,
    confidence: '0.970',
    extractedViews: 9000,
    extractedGeoPct: '80.00',
    reasons: [],
    errorCode: null,
    modelName: 'm',
  },
};
const counts = { GREEN: 1, AMBER: 0, RED: 0, PENDING: 0, MANUAL: 0 };

let batchStatus = 200;
const calls: Array<{ url: string; init?: RequestInit }> = [];

beforeEach(() => {
  calls.length = 0;
  batchStatus = 200;
  Object.defineProperty(global.crypto, 'randomUUID', {
    configurable: true,
    value: () => 'uuid-1',
  });
  global.fetch = jest.fn((url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const isBatch = String(url).endsWith('/batch-decide');
    const status = isBatch ? batchStatus : 200;
    return Promise.resolve({
      ok: status < 300,
      status,
      json: async () =>
        isBatch
          ? { approved: [{ claimId: 'clm-1' }], skipped: [] }
          : { items: [item], counts },
    } as Response);
  }) as unknown as typeof fetch;
});

async function openBatch() {
  render(<BonusQueuePage />);
  fireEvent.click(await screen.findByLabelText('Select Gold recap'));
  fireEvent.click(screen.getByRole('button', { name: 'Batch approve (1)' }));
  const approve = screen.getByRole('button', { name: 'Approve' });
  fireEvent.change(screen.getByLabelText('code'), {
    target: { value: '123456' },
  });
  // the bot check must be confirmed first
  expect(approve).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/Bot \/ paid-traffic check passed/i));
  fireEvent.click(approve);
}

const batchCalls = () => calls.filter((c) => c.url.endsWith('/batch-decide'));

it('sends the figures shown, the step-up token and an Idempotency-Key', async () => {
  await openBatch();

  await waitFor(() => expect(batchCalls()).toHaveLength(1));
  const { init } = batchCalls()[0]!;
  expect(init?.headers).toMatchObject({
    'Idempotency-Key': 'bonus-batch-uuid-1',
    'X-Payout-Step-Up': 'step-up-token',
  });
  expect(JSON.parse(String(init?.body))).toEqual({
    action: 'APPROVE',
    claims: [
      {
        claimId: 'clm-1',
        expectedViews: 9000,
        expectedTargetGeoSharePct: 80,
        expectedBotCheckPassed: true,
      },
    ],
  });
  expect(await screen.findByText('1 approved, 0 skipped')).toBeInTheDocument();
});

it('reloads the queue after a 504 and never retries by itself', async () => {
  batchStatus = 504;
  await openBatch();

  expect(await screen.findByText(/took too long/)).toBeInTheDocument();
  expect(batchCalls()).toHaveLength(1);
  const last = calls.at(-1)!;
  expect(last.url).toContain('/bonus-claims/queue?lane=GREEN');
});
