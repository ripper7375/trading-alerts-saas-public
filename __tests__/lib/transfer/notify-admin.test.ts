/**
 * @jest-environment node
 */

/**
 * WP-B3: the admin gets an e-mail when a slip arrives. It carries the order
 * reference and a link to the review page, no personal data, and a mail
 * failure never fails the customer's upload.
 */

const mockSend = jest.fn();
jest.mock('@/lib/email/email', () => ({
  __esModule: true,
  sendEmail: (...a: unknown[]) => mockSend(...a),
}));
const mockWarn = jest.fn();
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: {
    warn: (...a: unknown[]) => mockWarn(...a),
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { notifyAdminOfSlip } from '@/lib/transfer/notify-admin';

const ENV = {
  ADMIN_NOTIFY_EMAIL: 'ops@example.com',
  NEXT_PUBLIC_APP_URL: 'https://app.example.com/',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSend.mockResolvedValue({ success: true });
});

describe('notifyAdminOfSlip', () => {
  it('sends the reference and the review link to the configured address', async () => {
    await notifyAdminOfSlip('DT23456789AB', ENV);
    const [to, subject, html] = mockSend.mock.calls[0]!;
    expect(to).toBe('ops@example.com');
    expect(subject).toBe('Transfer slip received: DT23456789AB');
    expect(html).toContain('https://app.example.com/admin/payments/transfers');
    expect(html).toContain('DT23456789AB');
  });

  it('does nothing without an address', async () => {
    await notifyAdminOfSlip('DT23456789AB', {});
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('never throws, so the upload is not failed by the mail provider', async () => {
    mockSend.mockRejectedValue(new Error('resend down'));
    await expect(
      notifyAdminOfSlip('DT23456789AB', ENV)
    ).resolves.toBeUndefined();
    expect(mockWarn).toHaveBeenCalled();
  });

  it('logs a refusal from the provider', async () => {
    mockSend.mockResolvedValue({ success: false, error: 'rejected' });
    await notifyAdminOfSlip('DT23456789AB', ENV);
    expect(mockWarn).toHaveBeenCalled();
  });
});
