/**
 * WP-B2: the three transfer surfaces, rendered with the real English
 * dictionary so the copy itself is checked.
 *
 *   TransferOffer   the link under the card button; only when the server says yes
 *   TransferPlanPicker  `/checkout/transfer`: choose a plan, create the order
 *   TransferOrderPage   `/checkout/transfer/{reference}`: notice FIRST, then QR,
 *                       amount, deadline, bank details, slip upload, status
 */
import fs from 'fs';
import path from 'path';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const dictionary = JSON.parse(
  fs
    .readFileSync(
      path.join(process.cwd(), 'lib/i18n/dictionaries/en-US.json'),
      'utf8'
    )
    .replace(/^﻿/, '')
) as Record<string, string>;

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => dictionary[key] ?? fallback ?? key,
    formatDateTime: (v: string) => `at:${v}`,
    formatCurrency: (usd: number) => `$${usd}`,
    language: 'en-US',
  }),
}));
jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({
    fourMonthPrice: 95,
    annualPrice: 205,
  }),
}));
jest.mock('qrcode', () => ({
  __esModule: true,
  default: {
    toDataURL: jest.fn(
      async (payload: string) => `data:image/png;qr,${payload}`
    ),
  },
  toDataURL: jest.fn(async (payload: string) => `data:image/png;qr,${payload}`),
}));

import { TransferOffer } from '@/components/transfer/transfer-offer';
import { TransferOrderPage } from '@/components/transfer/transfer-order-page';
import { TransferPlanPicker } from '@/components/transfer/transfer-plan-picker';

const mockFetch = jest.fn();
const reply = (status: number, body: unknown) =>
  new Response(body === null ? null : JSON.stringify(body), { status });
const t = (key: string) => dictionary[key]!;

const VIEW = {
  reference: 'DT23456789AB',
  planType: 'FOUR_MONTH',
  priceUsd: 95,
  amountThb: 3325,
  expiresAt: '2026-12-14T10:00:00.000Z',
  status: 'AWAITING_SLIP',
  qrPayload: '000201010212PAYLOAD6304ABCD',
  bank: {
    bankName: 'Some Bank',
    accountNumber: '123-4-56789-0',
    accountName: 'Account Name',
  },
  notice: { seller: 'DavinTrade LLC', payeeName: 'Payee Name' },
};

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch as unknown as typeof fetch;
});

describe('TransferOffer', () => {
  it('renders nothing unless the server says yes', async () => {
    mockFetch.mockResolvedValue(reply(200, { available: false }));
    const { container } = render(<TransferOffer />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when the question fails', async () => {
    mockFetch.mockRejectedValue(new Error('offline'));
    const { container } = render(<TransferOffer />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('links to the transfer page on a yes', async () => {
    mockFetch.mockResolvedValue(reply(200, { available: true }));
    render(<TransferOffer />);
    const link = await screen.findByRole('link', {
      name: t('checkout.transfer_cta'),
    });
    expect(link).toHaveAttribute('href', '/checkout/transfer');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/payments/transfer',
      expect.objectContaining({ cache: 'no-store' })
    );
  });
});

describe('TransferPlanPicker', () => {
  it('offers the two public plans with the live SystemConfig prices, never monthly', () => {
    render(<TransferPlanPicker />);
    expect(screen.getByRole('radio', { name: /4-Month/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Annual/ })).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /Monthly/ })).toBeNull();
    expect(screen.getByText(/\$95/)).toBeInTheDocument();
    expect(screen.getByText(/\$205/)).toBeInTheDocument();
  });

  it('creates the order for the chosen plan and goes to its page', async () => {
    mockFetch.mockResolvedValue(reply(201, VIEW));
    render(<TransferPlanPicker />);

    fireEvent.click(screen.getByRole('radio', { name: /Annual/ }));
    fireEvent.click(
      screen.getByRole('button', { name: t('transfer.start_order') })
    );

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith('/checkout/transfer/DT23456789AB')
    );
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/payments/transfer/orders');
    expect(JSON.parse(init.body)).toEqual({ planType: 'YEARLY' });
  });

  it('preselects the four-month plan', async () => {
    mockFetch.mockResolvedValue(reply(201, VIEW));
    render(<TransferPlanPicker />);
    fireEvent.click(
      screen.getByRole('button', { name: t('transfer.start_order') })
    );
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(JSON.parse(mockFetch.mock.calls[0]![1].body)).toEqual({
      planType: 'FOUR_MONTH',
    });
  });

  it.each([
    [503, { code: 'NO_LIVE_RATE' }, 'transfer.error_no_rate'],
    [409, { code: 'ORDER_IN_REVIEW' }, 'transfer.error_generic'],
    [404, { error: 'Not found' }, 'transfer.error_generic'],
  ])('shows the right message for a %i', async (status, body, key) => {
    mockFetch.mockResolvedValue(reply(status, body));
    render(<TransferPlanPicker />);
    fireEvent.click(
      screen.getByRole('button', { name: t('transfer.start_order') })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(t(key));
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('TransferOrderPage', () => {
  it('says who the seller is and what the banking app will show BEFORE the QR code', async () => {
    mockFetch.mockResolvedValue(reply(200, VIEW));
    render(<TransferOrderPage reference="DT23456789AB" />);

    const notice = await screen.findByText(
      t('transfer.seller_notice')
        .replace('{payee}', 'Payee Name')
        .replace('DavinTrade LLC', 'DavinTrade LLC')
    );
    expect(notice).toHaveTextContent(/DavinTrade LLC/);
    const qr = await screen.findByAltText(t('transfer.scan_qr'));
    expect(
      notice.compareDocumentPosition(qr) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('shows the amount in baht, the reference, the deadline and the bank account', async () => {
    mockFetch.mockResolvedValue(reply(200, VIEW));
    render(<TransferOrderPage reference="DT23456789AB" />);

    expect(await screen.findByText(/3,325/)).toBeInTheDocument();
    expect(screen.getByText('DT23456789AB')).toBeInTheDocument();
    expect(
      screen.getByText(
        t('transfer.deadline').replace('{date}', 'at:2026-12-14T10:00:00.000Z')
      )
    ).toBeInTheDocument();
    expect(screen.getByText('123-4-56789-0')).toBeInTheDocument();
    expect(screen.getByText('Some Bank')).toBeInTheDocument();
  });

  it('renders the QR from the server payload', async () => {
    mockFetch.mockResolvedValue(reply(200, VIEW));
    render(<TransferOrderPage reference="DT23456789AB" />);
    const image = await screen.findByAltText(t('transfer.scan_qr'));
    await waitFor(() =>
      expect(image).toHaveAttribute(
        'src',
        `data:image/png;qr,${VIEW.qrPayload}`
      )
    );
  });

  it('keeps the send button disabled until a file is chosen AND consent is ticked', async () => {
    mockFetch.mockResolvedValue(reply(200, VIEW));
    render(<TransferOrderPage reference="DT23456789AB" />);
    const send = await screen.findByRole('button', {
      name: t('transfer.submit_slip'),
    });
    expect(send).toBeDisabled();

    const file = new File([new Uint8Array(10)], 'slip.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(screen.getByLabelText(t('transfer.upload_slip')), {
      target: { files: [file] },
    });
    expect(send).toBeDisabled();
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('transfer.consent') })
    );
    expect(send).toBeEnabled();
  });

  it('uploads the slip with consent=true as multipart, then shows the pending status', async () => {
    mockFetch
      .mockResolvedValueOnce(reply(200, VIEW))
      .mockResolvedValueOnce(reply(204, null))
      .mockResolvedValueOnce(
        reply(200, {
          ...VIEW,
          status: 'PENDING_REVIEW',
          qrPayload: null,
          bank: null,
        })
      );
    render(<TransferOrderPage reference="DT23456789AB" />);

    const file = new File([new Uint8Array(10)], 'slip.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(await screen.findByLabelText(t('transfer.upload_slip')), {
      target: { files: [file] },
    });
    fireEvent.click(
      screen.getByRole('checkbox', { name: t('transfer.consent') })
    );
    fireEvent.click(
      screen.getByRole('button', { name: t('transfer.submit_slip') })
    );

    expect(
      await screen.findByText(t('transfer.status_pending'))
    ).toBeInTheDocument();
    const [url, init] = mockFetch.mock.calls[1]!;
    expect(url).toBe('/api/payments/transfer/orders/DT23456789AB/slip');
    expect(init.method).toBe('POST');
    expect((init.body as FormData).get('consent')).toBe('true');
    // jsdom's File is not Node's, so FormData stringifies it here; in a browser it is the File.
    expect((init.body as FormData).has('file')).toBe(true);
  });

  it.each([
    [409, { code: 'SLIP_REUSED' }, 'transfer.error_slip_reused'],
    [415, { code: 'NOT_AN_IMAGE' }, 'transfer.error_bad_file'],
    [413, { code: 'TOO_LARGE' }, 'transfer.error_bad_file'],
    [500, { code: 'X' }, 'transfer.error_generic'],
  ])(
    'shows the right message when the upload answers %i',
    async (status, body, key) => {
      mockFetch
        .mockResolvedValueOnce(reply(200, VIEW))
        .mockResolvedValueOnce(reply(status, body));
      render(<TransferOrderPage reference="DT23456789AB" />);
      const file = new File([new Uint8Array(10)], 'slip.jpg', {
        type: 'image/jpeg',
      });
      fireEvent.change(
        await screen.findByLabelText(t('transfer.upload_slip')),
        {
          target: { files: [file] },
        }
      );
      fireEvent.click(
        screen.getByRole('checkbox', { name: t('transfer.consent') })
      );
      fireEvent.click(
        screen.getByRole('button', { name: t('transfer.submit_slip') })
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(t(key));
    }
  );

  it.each([
    ['PENDING_REVIEW', 'transfer.status_pending'],
    ['EXPIRED', 'transfer.status_expired'],
    ['APPROVED', 'transfer.status_approved'],
    ['REJECTED', 'transfer.status_closed'],
    ['REFUNDED', 'transfer.status_closed'],
  ])(
    'a %s order shows its message and no QR, upload or bank details',
    async (status, key) => {
      mockFetch.mockResolvedValue(
        reply(200, { ...VIEW, status, qrPayload: null, bank: null })
      );
      render(<TransferOrderPage reference="DT23456789AB" />);
      expect(await screen.findByText(t(key))).toBeInTheDocument();
      expect(screen.queryByAltText(t('transfer.scan_qr'))).toBeNull();
      expect(screen.queryByLabelText(t('transfer.upload_slip'))).toBeNull();
      expect(screen.queryByText('123-4-56789-0')).toBeNull();
    }
  );

  it('shows a generic error, not a reason, for an unknown order or any failure', async () => {
    mockFetch.mockResolvedValue(reply(404, { error: 'Not found' }));
    render(<TransferOrderPage reference="DT23456789AB" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      t('transfer.error_generic')
    );
    expect(screen.queryByText(/DavinTrade LLC/)).toBeNull();
  });
});
