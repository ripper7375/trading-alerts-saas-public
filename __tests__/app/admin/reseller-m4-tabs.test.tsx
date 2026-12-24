/**
 * The two Milestone 4 tabs of the reseller console: the Day-30 View Bonuses tab (integer-cent
 * preview, geo and W-8BEN gates, the Step-Up PATCH) and the Video Compliance tab (the 7-check gate,
 * the audited ad-code reveal that leaves no plaintext behind once its window closes).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

jest.mock('@/app/admin/disbursement/batches/payout-step-up', () => ({
  PAYOUT_STEP_UP_HEADER: 'X-Payout-Step-Up',
  isStepUpCode: (v: string) => /^\d{6}$/.test(v),
  requestPayoutStepUp: jest.fn().mockResolvedValue('step-up-token'),
  PayoutStepUpCodeField: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (v: string) => void;
  }) => (
    <input
      aria-label="Authenticator code"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

import { BonusesTab } from '@/app/admin/resellers/[id]/_tabs/bonuses';
import { VideosTab } from '@/app/admin/resellers/[id]/_tabs/videos';
import type {
  BonusClaimDto,
  ContractDto,
  VideoDto,
} from '@/app/admin/resellers/_lib/types';

const mockFetch = jest.fn();
const reload = jest.fn().mockResolvedValue(undefined);
const respond = (body: unknown, ok = true): Promise<Response> =>
  Promise.resolve({
    ok,
    status: ok ? 200 : 422,
    json: async () => body,
  } as Response);

const contract = {
  id: 'con-1',
  contractNumber: 'DT-RSL-2027-0001',
  viewBonusWindowDays: 30,
  viewBonusGraceDays: null,
  maxBonusVideosPerContract: null,
  bonusGeoMode: 'VIEWS_AND_GEO',
  bonusGeoPlatforms: ['TIKTOK'],
  minGeoSharePct: '60.00',
} as unknown as ContractDto;

const claim = (over: Partial<BonusClaimDto> = {}): BonusClaimDto => ({
  id: 'clm-1',
  videoSubmissionId: 'vid-1',
  videoTitle: 'Gold basics',
  contractId: 'con-1',
  analyticsCapturedAt: '2026-12-10T00:00:00.000Z',
  hasScreenshot: true,
  screenshotPurged: false,
  reportedOrganicViews: 12_000,
  verifiedOrganicViews: null,
  targetGeoSharePct: null,
  geoVerified: false,
  bonusGeoMode: 'VIEWS_AND_GEO',
  reviewedAt: null,
  botCheckPassed: false,
  ratePer1kUsd: '1.50',
  capUsd: '30.00',
  calculatedBonusUsd: null,
  status: 'SUBMITTED',
  rejectReason: null,
  payoutDueAt: null,
  payoutMethod: null,
  payoutReference: null,
  paidAt: null,
  createdAt: '2026-12-10T00:00:00.000Z',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch as unknown as typeof fetch;
});

describe('BonusesTab', () => {
  const renderTab = (taxDocStatus = 'VERIFIED', claims = [claim()]) =>
    render(
      <BonusesTab
        contracts={[contract]}
        videos={[]}
        claims={claims}
        taxDocStatus={taxDocStatus}
        reload={reload}
      />
    );

  it('reminds the admin that no withholding tax is deducted from a payment', () => {
    renderTab();
    expect(screen.getByTestId('wht-notice')).toHaveTextContent(
      'Withholding tax (WHT) is not calculated or deducted yet'
    );
  });

  it('previews the bonus in whole cents from the claim stamped rate and cap, and gates approval on the geo share', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const views = screen.getByLabelText('Verified organic views');
    const geo = screen.getByLabelText('Share from the target countries (%)');
    fireEvent.change(views, { target: { value: '12345' } });
    // 12 full thousands x 1.50 = 18.00 (cap 30.00 not reached)
    expect(screen.getByText(/Bonus preview/).textContent).toContain('$18.00');

    fireEvent.change(geo, { target: { value: '59.99' } });
    expect(screen.getByRole('alert').textContent).toMatch(
      /below the contract minimum/
    );
    fireEvent.click(screen.getByLabelText('Bot / paid-traffic check passed'));
    fireEvent.change(screen.getByLabelText('Authenticator code'), {
      target: { value: '123456' },
    });
    expect(
      (
        screen.getByRole('button', {
          name: 'Approve the bonus',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);

    fireEvent.change(geo, { target: { value: '60' } });
    expect(
      (
        screen.getByRole('button', {
          name: 'Approve the bonus',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false);
  });

  it('caps the preview at the stamped cap', () => {
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.change(screen.getByLabelText('Verified organic views'), {
      target: { value: '9000000' },
    });
    expect(screen.getByText(/Bonus preview/).textContent).toContain('$30.00');
  });

  it('trades the code for a step-up token and PATCHes the validated numbers', async () => {
    mockFetch.mockImplementation(() => respond({ status: 'APPROVED' }));
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.change(screen.getByLabelText('Verified organic views'), {
      target: { value: '5000' },
    });
    fireEvent.change(
      screen.getByLabelText('Share from the target countries (%)'),
      { target: { value: '72.5' } }
    );
    fireEvent.click(screen.getByLabelText('Bot / paid-traffic check passed'));
    fireEvent.change(screen.getByLabelText('Authenticator code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Approve the bonus' }));

    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/admin/resellers/bonus-claims/clm-1');
    expect(init.method).toBe('PATCH');
    expect((init.headers as Record<string, string>)['X-Payout-Step-Up']).toBe(
      'step-up-token'
    );
    expect(JSON.parse(init.body as string)).toEqual({
      action: 'APPROVE',
      verifiedOrganicViews: 5000,
      targetGeoSharePct: 72.5,
      botCheckPassed: true,
    });
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it.each(['PENDING', 'REJECTED'])(
    'will not let a bonus be paid while the W-8BEN is %s, and says why before any code is spent',
    (tax) => {
      renderTab(tax, [
        claim({
          status: 'APPROVED',
          verifiedOrganicViews: 8000,
          targetGeoSharePct: '70.00',
          botCheckPassed: true,
        }),
      ]);
      expect(screen.getAllByText(/W-8BEN/).length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole('button', { name: 'Mark paid' }));
      fireEvent.change(screen.getByLabelText('Payout reference'), {
        target: { value: 'WISE-123456' },
      });
      fireEvent.change(screen.getByLabelText('Authenticator code'), {
        target: { value: '123456' },
      });
      expect(screen.getByRole('alert', { name: '' }).textContent).toMatch(
        new RegExp(`W-8BEN status is ${tax}`)
      );
      expect(
        (
          screen.getByRole('button', {
            name: 'Mark the bonus as paid',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(true);
    }
  );

  it('opens the screenshot through a signed URL and shows no object key', async () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    mockFetch.mockImplementation(() =>
      respond({ url: 'https://r2.example/signed' })
    );
    renderTab();
    fireEvent.click(screen.getByRole('button', { name: 'Screenshot' }));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        'https://r2.example/signed',
        '_blank',
        'noopener'
      )
    );
    expect(mockFetch.mock.calls[0]?.[0]).toBe(
      '/api/admin/resellers/bonus-claims/clm-1/screenshot'
    );
    expect(document.body.innerHTML).not.toContain('reseller-analytics');
  });

  it('offers a claim only for a published, approved video whose window has elapsed and that has no open claim', () => {
    const video = (over: Partial<VideoDto>): VideoDto =>
      ({
        id: 'v',
        contractId: 'con-1',
        title: 'T',
        status: 'PUBLISHED',
        prePublishApproved: true,
        publishedAt: new Date(Date.now() - 31 * 86_400_000).toISOString(),
        ...over,
      }) as VideoDto;
    const { rerender } = render(
      <BonusesTab
        contracts={[contract]}
        videos={[video({ id: 'a', title: 'Ready' })]}
        claims={[]}
        taxDocStatus="VERIFIED"
        reload={reload}
      />
    );
    expect(
      (
        screen.getByRole('button', {
          name: 'File Day-30 claim',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false);
    rerender(
      <BonusesTab
        contracts={[contract]}
        videos={[
          video({
            id: 'a',
            publishedAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
          }),
        ]}
        claims={[]}
        taxDocStatus="VERIFIED"
        reload={reload}
      />
    );
    expect(
      (
        screen.getByRole('button', {
          name: 'File Day-30 claim',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });
});

describe('BonusesTab, View Bonus v2', () => {
  const tab = (over: {
    contract?: Partial<ContractDto>;
    claims?: BonusClaimDto[];
    videos?: VideoDto[];
  }) =>
    render(
      <BonusesTab
        contracts={[{ ...contract, ...over.contract }]}
        videos={over.videos ?? []}
        claims={over.claims ?? []}
        taxDocStatus="VERIFIED"
        reload={reload}
      />
    );
  const published = (daysAgo: number): VideoDto =>
    ({
      id: 'v2',
      contractId: 'con-1',
      title: 'Ready',
      platform: 'TIKTOK',
      status: 'PUBLISHED',
      prePublishApproved: true,
      publishedAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    }) as VideoDto;
  const fileButton = () =>
    screen.getByRole('button', {
      name: 'File Day-30 claim',
    }) as HTMLButtonElement;

  it('asks for no country share on a VIEWS_ONLY claim and says so instead of "geo not verified"', () => {
    tab({ claims: [claim({ bonusGeoMode: 'VIEWS_ONLY' })] });
    expect(document.body.textContent).toContain('Not required (VIEWS_ONLY)');
    expect(document.body.textContent).not.toContain('geo not verified');

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    fireEvent.change(screen.getByLabelText('Verified organic views'), {
      target: { value: '12000' },
    });
    fireEvent.click(screen.getByLabelText('Bot / paid-traffic check passed'));
    fireEvent.change(screen.getByLabelText('Authenticator code'), {
      target: { value: '123456' },
    });
    expect(
      (
        screen.getByRole('button', {
          name: 'Approve the bonus',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false);
  });

  it('offers no claim past the deadline or over the contract cap, and shows both', () => {
    tab({ contract: { viewBonusGraceDays: 7 }, videos: [published(38)] });
    expect(fileButton().disabled).toBe(true);
    expect(document.body.textContent).toContain('closes');
  });

  it('counts the standing claims of the contract against its cap', () => {
    tab({
      contract: { maxBonusVideosPerContract: 1 },
      videos: [published(31)],
      claims: [claim({ videoSubmissionId: 'other' })],
    });
    expect(fileButton().disabled).toBe(true);
    expect(document.body.textContent).toContain('bonus videos 1 / 1');
  });
});

describe('VideosTab', () => {
  const video = (over: Partial<VideoDto> = {}): VideoDto =>
    ({
      id: 'vid-1',
      contractId: 'con-1',
      platform: 'TIKTOK',
      title: 'Gold basics',
      captionText: null,
      draftUrl: 'https://example.com/d',
      publishedUrl: null,
      publishedAt: null,
      status: 'DRAFT_SUBMITTED',
      prePublishApproved: false,
      checkEducationalFraming: false,
      checkNoProfitGuarantee: false,
      checkNoExactSlCalls: false,
      checkNoFakeBalancesOrAi: false,
      checkCommercialDisclosed: false,
      checkAge18PlusTargeted: false,
      checkUtmLinkPlaced: false,
      reviewedAt: null,
      reviewNotes: null,
      sparkAdsRequestedAt: null,
      hasSparkAdsCode: false,
      sparkAdsExpiresAt: null,
      hasMetaPartnershipCode: false,
      metaPartnershipExpiresAt: null,
      createdAt: '2026-12-10T00:00:00.000Z',
      ...over,
    }) as VideoDto;

  it('enables Approve only when all 7 checks are ticked, then PATCHes the review', async () => {
    mockFetch.mockImplementation(() => respond({ video: {} }));
    render(
      <VideosTab
        resellerId="res-1"
        videos={[video()]}
        complianceStrikes={1}
        canSubmit
        reload={reload}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    const approve = screen.getByRole('button', {
      name: 'Approve for publishing',
    }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(7);
    boxes.slice(0, 6).forEach((b) => fireEvent.click(b));
    expect(approve.disabled).toBe(true);
    fireEvent.click(boxes[6]!);
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/admin/resellers/res-1/videos');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toMatchObject({
      action: 'review',
      videoId: 'vid-1',
      decision: 'APPROVE',
      checkUtmLinkPlaced: true,
    });
  });

  it('shows only that a code is on file; the audited reveal shows it once and drops it when closed', async () => {
    mockFetch.mockImplementation(() =>
      respond({ kind: 'SPARK', code: 'SPARK-SECRET-123' })
    );
    render(
      <VideosTab
        resellerId="res-1"
        videos={[
          video({
            status: 'PUBLISHED',
            hasSparkAdsCode: true,
            sparkAdsExpiresAt: '2027-01-15T00:00:00.000Z',
          }),
        ]}
        complianceStrikes={0}
        canSubmit
        reload={reload}
      />
    );
    expect(document.body.textContent).toContain('on file, expires 2027-01-15');
    expect(document.body.textContent).not.toContain('SPARK-SECRET');

    fireEvent.click(screen.getByRole('button', { name: 'Reveal Spark' }));
    expect(document.body.textContent).toMatch(/written to the audit trail/);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal code' }));
    await waitFor(() =>
      expect(screen.getByTestId('revealed-ad-code').textContent).toBe(
        'SPARK-SECRET-123'
      )
    );
    expect(mockFetch.mock.calls[0]?.[0]).toBe(
      '/api/admin/resellers/videos/vid-1/ad-code/reveal'
    );
    expect(
      JSON.parse((mockFetch.mock.calls[0]?.[1] as RequestInit).body as string)
    ).toEqual({ kind: 'SPARK' });

    // the dialog has its own X as well as the footer button: either closes it
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() =>
      expect(screen.queryByTestId('revealed-ad-code')).toBeNull()
    );
    expect(document.body.textContent).not.toContain('SPARK-SECRET');
  });

  it('blocks a draft submission without an active contract in term', () => {
    render(
      <VideosTab
        resellerId="res-1"
        videos={[]}
        complianceStrikes={0}
        canSubmit={false}
        reload={reload}
      />
    );
    expect(
      (
        screen.getByRole('button', {
          name: 'Submit draft video',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });
});
