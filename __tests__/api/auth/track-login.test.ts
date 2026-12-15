/**
 * @jest-environment node
 */
/**
 * POST /api/auth/track-login: starts the account's saved language from the browser's
 * when it has none. Since WS-21 it writes no login history and sends no alert: the
 * server does both at sign-in (`lib/security/sign-in-alerts.ts`), so the browser hook
 * cannot raise a second alert or a second history row.
 */
const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...args: unknown[]) => mockGetServerSession(...args),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));

const order: string[] = [];
// Still mocked, so the route CAN call them: the tests assert that it does not.
const mockRecordLoginAttempt = jest.fn();
const mockSendNewDeviceAlert = jest.fn();
jest.mock('@/lib/security/device-detection', () => ({
  getLoginContext: jest.fn().mockResolvedValue({
    device: { deviceType: 'desktop' },
    location: { city: 'Bangkok', country: 'Thailand' },
  }),
  recordLoginAttempt: (...args: unknown[]) => mockRecordLoginAttempt(...args),
  sendNewDeviceAlert: (...args: unknown[]) => mockSendNewDeviceAlert(...args),
}));

const mockRemember = jest.fn();
const mockSyncLocale = jest.fn();
jest.mock('@/lib/email/recipient-locale', () => ({
  rememberAccountLocaleIfAbsent: (...args: unknown[]) => mockRemember(...args),
  syncAccountLocaleFromRequest: (...args: unknown[]) => mockSyncLocale(...args),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/auth/track-login/route';

const post = (cookie?: string): NextRequest =>
  new NextRequest('http://localhost/api/auth/track-login', {
    method: 'POST',
    body: JSON.stringify({ provider: 'credentials' }),
    ...(cookie ? { headers: { cookie } } : {}),
  });

beforeEach(() => {
  jest.clearAllMocks();
  order.length = 0;
  mockGetServerSession.mockResolvedValue({ user: { id: 'u1' } });
  mockRecordLoginAttempt.mockResolvedValue({ isNewDevice: true });
  mockRemember.mockImplementation(async () => {
    order.push('remember');
  });
  mockSyncLocale.mockImplementation(async () => {
    order.push('sync');
  });
  mockSendNewDeviceAlert.mockImplementation(async () => {
    order.push('alert');
  });
});

describe('POST /api/auth/track-login', () => {
  it("starts the saved language from the browser's", async () => {
    const response = await POST(post());
    expect(response.status).toBe(200);
    expect(mockRemember).toHaveBeenCalledWith('u1');
    expect(order).toEqual(['remember']);
  });

  it('writes no login history and sends no alert (the server does, at sign-in)', async () => {
    const response = await POST(post());
    expect(response.status).toBe(200);
    expect(mockRecordLoginAttempt).not.toHaveBeenCalled();
    expect(mockSendNewDeviceAlert).not.toHaveBeenCalled();
  });

  it('answers with the device and the place, and no verdict on the device', async () => {
    const body = await (await POST(post())).json();
    expect(body).toEqual({
      success: true,
      deviceType: 'desktop',
      location: 'Bangkok, Thailand',
    });
  });

  it('does nothing for a visitor who is not signed in', async () => {
    mockGetServerSession.mockResolvedValue(null);
    const response = await POST(post());
    expect(response.status).toBe(401);
    expect(mockRemember).not.toHaveBeenCalled();
    expect(mockSendNewDeviceAlert).not.toHaveBeenCalled();
  });

  describe('a language the visitor picked before signing in', () => {
    const explicit =
      'davintrade-locale=th; davintrade-formats=DMY.24h; davintrade-locale-explicit=1';

    it("syncs the browser's explicit choice to the account, even over an older saved language", async () => {
      const request = post(explicit);
      const response = await POST(request);
      expect(response.status).toBe(200);
      expect(mockSyncLocale).toHaveBeenCalledWith('u1', request, {
        explicit: true,
      });
      expect(mockRemember).not.toHaveBeenCalled();
      expect(order).toEqual(['sync']);
    });

    it('expires the explicit marker once it is synced, so another browser never overwrites the account', async () => {
      const response = await POST(post(explicit));
      const marker = response.cookies.get('davintrade-locale-explicit');
      expect(marker?.value).toBe('');
      expect(marker?.maxAge).toBe(0);
      expect(marker?.path).toBe('/');
    });

    it('does not overwrite a saved language on a passive visit (no marker)', async () => {
      const response = await POST(
        post('davintrade-locale=th; davintrade-formats=DMY.24h')
      );
      expect(mockSyncLocale).not.toHaveBeenCalled();
      expect(mockRemember).toHaveBeenCalledWith('u1');
      expect(
        response.cookies.get('davintrade-locale-explicit')
      ).toBeUndefined();
    });

    it('keeps the marker for a visitor who is not signed in', async () => {
      mockGetServerSession.mockResolvedValue(null);
      const response = await POST(post(explicit));
      expect(response.status).toBe(401);
      expect(mockSyncLocale).not.toHaveBeenCalled();
      expect(
        response.cookies.get('davintrade-locale-explicit')
      ).toBeUndefined();
    });
  });
});
