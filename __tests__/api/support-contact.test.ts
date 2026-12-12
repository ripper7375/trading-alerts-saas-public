/**
 * POST /api/support/contact -- a signed-in trader's message to support.
 * Delivered to support@davintrade.app, answered to the account's own address.
 */

const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));

const mockSendEmail = jest.fn();
jest.mock('@/lib/email/email', () => ({
  __esModule: true,
  sendEmail: (...a: unknown[]) => mockSendEmail(...a),
}));

const mockCheckRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  __esModule: true,
  checkRateLimit: (...a: unknown[]) => mockCheckRateLimit(...a),
}));

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

import { POST } from '@/app/api/support/contact/route';

const USER = {
  id: 'user-1',
  email: 'trader@example.com',
  name: 'Pat Trader',
  tier: 'PRO',
};

function post(body: unknown): Promise<Response> {
  return POST({
    json: async () => {
      if (body === 'not json') throw new SyntaxError('bad json');
      return body;
    },
  } as never);
}

beforeEach(() => {
  jest.resetAllMocks();
  mockGetServerSession.mockResolvedValue({ user: USER });
  mockCheckRateLimit.mockResolvedValue({ success: true });
  mockSendEmail.mockResolvedValue({ success: true });
});

describe('POST /api/support/contact', () => {
  it('mails the support inbox, to be answered to the trader', async () => {
    const res = await post({
      category: 'Billing Payment Issue',
      message: 'I was charged twice.',
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const [to, subject, html, options] = mockSendEmail.mock.calls[0]!;
    expect(to).toBe('support@davintrade.app');
    expect(subject).toBe(
      '[Support] Billing Payment Issue - trader@example.com'
    );
    expect(html).toContain('I was charged twice.');
    expect(html).toContain('trader@example.com');
    expect(html).toContain('user-1');
    expect(options).toEqual({ replyTo: 'trader@example.com' });
  });

  it('escapes the message and keeps line breaks out of the subject', async () => {
    await post({
      category: 'Other\r\nBcc: someone@example.com',
      message: '<script>alert(1)</script> & more',
    });

    const [, subject, html] = mockSendEmail.mock.calls[0]!;
    expect(String(subject)).not.toMatch(/[\r\n]/);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; more');
  });

  it('refuses a visitor who is not signed in, without mailing', async () => {
    mockGetServerSession.mockResolvedValue(null);
    const res = await post({ category: 'Other', message: 'hello' });
    expect(res.status).toBe(401);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('refuses an account with no e-mail address to answer to', async () => {
    mockGetServerSession.mockResolvedValue({ user: { ...USER, email: null } });
    const res = await post({ category: 'Other', message: 'hello' });
    expect(res.status).toBe(400);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it.each([
    ['not json', 'not json'],
    ['no body', null],
    ['no message', { category: 'Other' }],
    ['no category', { message: 'hello' }],
    ['a blank message', { category: 'Other', message: '   ' }],
    ['a category that is not text', { category: 7, message: 'hello' }],
    [
      'a message over the limit',
      { category: 'Other', message: 'x'.repeat(4001) },
    ],
  ])('answers 400 to %s', async (_name, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('accepts a message exactly at the limit', async () => {
    const res = await post({ category: 'Other', message: 'x'.repeat(4000) });
    expect(res.status).toBe(200);
  });

  it('answers 429 past five messages an hour, without mailing', async () => {
    mockCheckRateLimit.mockResolvedValue({ success: false });
    const res = await post({ category: 'Other', message: 'hello' });
    expect(res.status).toBe(429);
    expect(mockCheckRateLimit).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ limit: 5, windowSeconds: 3600 })
    );
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('still delivers when the rate limiter cannot be reached', async () => {
    mockCheckRateLimit.mockRejectedValue(new Error('redis down'));
    const res = await post({ category: 'Other', message: 'hello' });
    expect(res.status).toBe(200);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it('answers 503 when the mail is not accepted, so the page can say so', async () => {
    mockSendEmail.mockResolvedValue({ success: false, error: 'nope' });
    const res = await post({ category: 'Other', message: 'hello' });
    expect(res.status).toBe(503);
  });
});
