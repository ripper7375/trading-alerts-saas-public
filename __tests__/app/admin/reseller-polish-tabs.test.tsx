/**
 * Pre-merge polish, admin console:
 *  - Codes tab: the "Sale reported" column and the "Mark sold" dialog (POST .../codes/report-sold);
 *  - Overview tab: the Filled Draft (.docx) download, the Schedule A summary table and the
 *    Copy Schedule A SHA-256 button.
 */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

jest.mock('@/app/admin/disbursement/batches/payout-step-up', () => ({
  PAYOUT_STEP_UP_HEADER: 'X-Payout-Step-Up',
  isStepUpCode: (v: string) => /^\d{6}$/.test(v),
  requestPayoutStepUp: jest.fn().mockResolvedValue('step-up-token'),
  PayoutStepUpCodeField: () => null,
}));

// The Public Directory Listing card (Milestone 6d) loads its own data; these tests are about the
// contracts section, so it is stubbed here (it has its own tests in public-listing-admin.test.ts).
jest.mock('@/app/admin/resellers/[id]/_tabs/public-listing-card', () => ({
  PublicListingCard: () => null,
}));

import { CodesTab } from '@/app/admin/resellers/[id]/_tabs/codes';
import { OverviewTab } from '@/app/admin/resellers/[id]/_tabs/overview';
import type {
  CodeDto,
  ContractDto,
  ProfileDto,
} from '@/app/admin/resellers/_lib/types';

const mockFetch = jest.fn();
const reload = jest.fn().mockResolvedValue(undefined);
const respond = (body: unknown, ok = true, status = 200): Promise<Response> =>
  Promise.resolve({ ok, status, json: async () => body } as Response);

const HASH = 'ab12'.repeat(16);

const code = (over: Partial<CodeDto> = {}): CodeDto => ({
  id: 'c-1',
  code: 'DAVIN-TON-AAAAAAAAAA',
  sequenceLabel: 'TON-001',
  contractId: 'con-1',
  status: 'PENDING_PAYMENT',
  durationDays: 30,
  pendingExpiresAt: '2027-01-01T00:00:00.000Z',
  soldReportedAt: null,
  settlementId: null,
  redeemedAt: null,
  ...over,
});

const contract = (over: Partial<ContractDto> = {}): ContractDto =>
  ({
    id: 'con-1',
    contractNumber: 'DT-2027-001',
    status: 'DRAFT',
    startDate: '2027-01-01T00:00:00.000Z',
    endDate: '2027-12-31T00:00:00.000Z',
    wholesalePriceUsd: '8.00',
    retailPriceUsd: '20.00',
    codeDurationDays: 30,
    initialBatchSize: 10,
    maxUnpaidCodes: 10,
    pendingCodeTtlDays: 90,
    remittanceSlaHours: 48,
    viewBonusRatePer1kUsd: '1.50',
    viewBonusCapUsd: '30.00',
    viewBonusWindowDays: 30,
    minGeoSharePct: '50.00',
    eligibleCountries: ['MY', 'TH'],
    agreementTemplateVersion: 'v3.1',
    agreementLanguage: 'EN',
    scheduleASha256: HASH,
    scheduleASummary: [
      { label: 'Term', value: '2027-01-01 to 2027-12-31 (UTC)' },
      { label: 'Wholesale price per code', value: 'USD 8.00' },
      { label: 'Eligible countries', value: 'MY, TH' },
    ],
    signerName: null,
    signedAt: null,
    hasSignedDocument: false,
    renewedFromContractId: null,
    terminationNoticeAt: null,
    terminationEffectiveAt: null,
    terminatingParty: null,
    terminationReason: null,
    ...over,
  }) as ContractDto;

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch as unknown as typeof fetch;
});

describe('admin CodesTab: Mark sold', () => {
  const list = (codes: CodeDto[]) => ({
    codes,
    pagination: { page: 1, pages: 1, total: codes.length },
  });

  it('shows when a sale was reported and offers a checkbox only on unreported unpaid codes', async () => {
    mockFetch.mockImplementation(() =>
      respond(
        list([
          code(),
          code({
            id: 'c-2',
            sequenceLabel: 'TON-002',
            soldReportedAt: '2026-12-16T10:00:00.000Z',
          }),
          code({ id: 'c-3', sequenceLabel: 'TON-003', status: 'ACTIVE' }),
        ])
      )
    );
    render(<CodesTab resellerId="res-1" contracts={[]} reload={reload} />);

    await screen.findByText('TON-001');
    expect(screen.getByLabelText('Select TON-001')).toBeInTheDocument();
    expect(screen.queryByLabelText('Select TON-002')).toBeNull();
    expect(screen.queryByLabelText('Select TON-003')).toBeNull();
    const reported = screen.getByText('TON-002').closest('tr')!;
    expect(within(reported).getByTestId('admin-code-sold')).toHaveTextContent(
      '2026-12-16 10:00 UTC'
    );
    expect(
      within(screen.getByText('TON-001').closest('tr')!).getByTestId(
        'admin-code-sold'
      )
    ).toHaveTextContent('-');
    expect(screen.getByRole('button', { name: /^Mark sold/ })).toBeDisabled();
  });

  it('POSTs the chosen ids (and the date typed) to the reseller report-sold route, then reloads', async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? respond({ reported: 1 })
        : respond(list([code(), code({ id: 'c-2', sequenceLabel: 'TON-002' })]))
    );
    render(<CodesTab resellerId="res-1" contracts={[]} reload={reload} />);
    await screen.findByText('TON-001');

    fireEvent.click(screen.getByLabelText('Select TON-001'));
    fireEvent.click(screen.getByRole('button', { name: 'Mark sold (1)' }));
    fireEvent.change(
      screen.getByLabelText(/Date and time the money was collected/),
      {
        target: { value: '2026-12-16T08:30' },
      }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mark sold' }));

    await waitFor(() => expect(reload).toHaveBeenCalled());
    const post = mockFetch.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === 'POST'
    )!;
    expect(post[0]).toBe('/api/admin/resellers/res-1/codes/report-sold');
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({
      codeIds: ['c-1'],
      soldAt: new Date('2026-12-16T08:30').toISOString(),
    });
  });

  it('omits soldAt when no date is typed and shows the server refusal', async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? respond(
            {
              error: 'A sale of one of these codes was already reported',
              code: 'ALREADY_REPORTED',
            },
            false,
            409
          )
        : respond(list([code()]))
    );
    render(<CodesTab resellerId="res-1" contracts={[]} reload={reload} />);
    await screen.findByText('TON-001');

    fireEvent.click(screen.getByLabelText('Select TON-001'));
    fireEvent.click(screen.getByRole('button', { name: 'Mark sold (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark sold' }));

    expect(await screen.findByText(/already reported/)).toBeInTheDocument();
    const post = mockFetch.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === 'POST'
    )!;
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({
      codeIds: ['c-1'],
    });
  });
});

describe('admin OverviewTab: Schedule A and the filled Draft', () => {
  const profile: ProfileDto = {
    id: 'res-1',
    partnerHandle: 'TON',
    fullLegalName: 'Test Creator',
    entityName: null,
    country: 'TH',
    primaryChannelUrl: 'https://example.test/c',
    primaryPlatform: 'TIKTOK',
    contactEmail: 'creator@example.test',
    messagingChannel: 'LINE',
    messagingHandle: '@c',
    utmUrl: 'https://example.test/?utm=ton',
    payoutMethod: 'SKRILL',
    payoutDetailsMasked: null,
    payoutDetailsUpdatedAt: null,
    taxDocStatus: 'PENDING',
    taxIdMasked: null,
    hasTaxDocument: false,
    complianceStrikes: 0,
    status: 'ACTIVE',
    suspensionReason: null,
    notes: null,
  };

  const renderTab = (contracts: ContractDto[]) =>
    render(
      <OverviewTab profile={profile} contracts={contracts} reload={reload} />
    );

  it.each(['DRAFT', 'SCHEDULED', 'ACTIVE'])(
    'offers the filled Draft download of a %s contract through the draft-docx route',
    (status) => {
      renderTab([contract({ status })]);

      const link = screen.getByRole('link', {
        name: 'Download Filled Draft (.docx)',
      });
      expect(link).toHaveAttribute(
        'href',
        '/api/admin/resellers/res-1/contracts/con-1/draft-docx'
      );
      expect(link).toHaveAttribute('download');
    }
  );

  it.each(['TERMINATED_BREACH', 'TERMINATED_CONVENIENCE', 'EXPIRED'])(
    'offers no Draft download for a %s contract',
    (status) => {
      renderTab([contract({ status })]);
      expect(
        screen.queryByRole('link', { name: /Download Filled Draft/ })
      ).toBeNull();
    }
  );

  it('lists the Schedule A summary lines and the full hash', () => {
    renderTab([contract()]);

    const table = screen.getByTestId('schedule-a-summary');
    expect(
      within(table).getByText('Wholesale price per code')
    ).toBeInTheDocument();
    expect(within(table).getByText('USD 8.00')).toBeInTheDocument();
    expect(within(table).getByText('MY, TH')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-a-sha')).toHaveTextContent(HASH);
  });

  it('omits the summary table when the figures could not be summarized', () => {
    renderTab([contract({ scheduleASummary: [] })]);
    expect(screen.queryByTestId('schedule-a-summary')).toBeNull();
  });

  it('copies exactly the stored Schedule A SHA-256 to the clipboard', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    renderTab([contract()]);

    fireEvent.click(
      screen.getByRole('button', { name: 'Copy Schedule A SHA-256' })
    );

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(HASH));
    expect(
      await screen.findByRole('button', { name: 'Copied' })
    ).toBeInTheDocument();
  });
});
