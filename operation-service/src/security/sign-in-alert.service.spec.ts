import type { PrismaService } from '../prisma/prisma.service';

const mockSendEmail = jest.fn();
jest.mock('../email/email.util', () => ({
  sendNewDeviceLoginEmail: (...a: unknown[]) => mockSendEmail(...a),
}));

import { SignInAlertService } from './sign-in-alert.service';

const CHROME_ON_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const USER = { id: 'user-1', email: 'alice@example.com', name: 'Alice' };
const CONTEXT = { userAgent: CHROME_ON_WINDOWS, ipAddress: '203.0.113.7' };

describe('SignInAlertService', () => {
  let prisma: {
    loginHistory: { findFirst: jest.Mock; create: jest.Mock };
    userPreferences: { findUnique: jest.Mock };
    securityAlert: { create: jest.Mock };
  };
  let service: SignInAlertService;

  beforeEach(() => {
    jest.resetAllMocks();
    prisma = {
      loginHistory: {
        findFirst: jest.fn().mockResolvedValue(null), // a device never seen
        create: jest.fn().mockResolvedValue({}),
      },
      userPreferences: {
        findUnique: jest.fn().mockResolvedValue({
          preferences: { language: 'de' },
        }),
      },
      securityAlert: { create: jest.fn().mockResolvedValue({}) },
    };
    mockSendEmail.mockResolvedValue({ success: true });
    service = new SignInAlertService(prisma as unknown as PrismaService);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('a new device: one login record, one alert row and one mail', async () => {
    await service.alert(USER, CONTEXT, { language: 'th' });

    expect(prisma.loginHistory.create).toHaveBeenCalledTimes(1);
    expect(prisma.loginHistory.create.mock.calls[0][0].data).toMatchObject({
      userId: 'user-1',
      status: 'SUCCESS',
      provider: 'credentials',
      isNewDevice: true,
      browser: 'Chrome',
      ipAddress: '203.0.113.7',
      deviceFingerprint: '8b059c4adec1a861cfb12629f680d7ae',
      country: 'Unknown',
      city: 'Unknown',
    });
    expect(prisma.securityAlert.create).toHaveBeenCalledTimes(1);
    expect(prisma.securityAlert.create.mock.calls[0][0].data).toMatchObject({
      userId: 'user-1',
      type: 'NEW_DEVICE_LOGIN',
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const [to, name, details] = mockSendEmail.mock.calls[0];
    expect([to, name]).toEqual(['alice@example.com', 'Alice']);
    expect(details).toMatchObject({
      device: 'Desktop',
      browser: 'Chrome 126.0',
      os: 'Windows 10/11',
      ipAddress: '203.0.113.7',
    });
    expect(details.location).toBe('Unknown, Unknown, Unknown');
  });

  it('looks the device up by fingerprint among successful sign-ins of the account', async () => {
    await service.alert(USER, CONTEXT, {});

    expect(prisma.loginHistory.findFirst).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        deviceFingerprint: '8b059c4adec1a861cfb12629f680d7ae',
        status: 'SUCCESS',
      },
    });
  });

  it('a known device: the login is recorded, nothing is sent', async () => {
    prisma.loginHistory.findFirst.mockResolvedValue({ id: 'earlier' });

    await service.alert(USER, CONTEXT, {});

    expect(prisma.loginHistory.create).toHaveBeenCalledTimes(1);
    expect(prisma.loginHistory.create.mock.calls[0][0].data.isNewDevice).toBe(
      false
    );
    expect(prisma.securityAlert.create).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('honours the newDeviceAlerts switch for a new device', async () => {
    prisma.userPreferences.findUnique.mockResolvedValue({
      preferences: { newDeviceAlerts: false },
    });

    await service.alert(USER, CONTEXT, {});

    expect(prisma.loginHistory.create).toHaveBeenCalledTimes(1);
    expect(prisma.securityAlert.create).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('mails a signed-out list on a known device with the switch off (D-23)', async () => {
    prisma.loginHistory.findFirst.mockResolvedValue({ id: 'earlier' });
    prisma.userPreferences.findUnique.mockResolvedValue({
      preferences: { newDeviceAlerts: false },
    });

    await service.alert(
      USER,
      CONTEXT,
      {},
      { signedOutDevices: ['Safari on iOS'] }
    );

    expect(prisma.securityAlert.create).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][2].signedOutDevices).toEqual([
      'Safari on iOS',
    ]);
  });

  it('an empty signed-out list is not a reason to send', async () => {
    prisma.loginHistory.findFirst.mockResolvedValue({ id: 'earlier' });

    await service.alert(USER, CONTEXT, {}, { signedOutDevices: [] });

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('a blank device name is not a reason to send, and is not listed', async () => {
    prisma.loginHistory.findFirst.mockResolvedValue({ id: 'earlier' });

    await service.alert(USER, CONTEXT, {}, { signedOutDevices: ['  ', ''] });
    expect(mockSendEmail).not.toHaveBeenCalled();

    await service.alert(
      USER,
      CONTEXT,
      {},
      { signedOutDevices: ['', 'Safari on iOS'] }
    );
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][2].signedOutDevices).toEqual([
      'Safari on iOS',
    ]);
  });

  it('writes the provider it is given', async () => {
    await service.alert(USER, CONTEXT, {}, { provider: 'refresh' });
    expect(prisma.loginHistory.create.mock.calls[0][0].data.provider).toBe(
      'refresh'
    );
  });

  describe('the language of the mail (Language Matching)', () => {
    it('is the browser that signed in, before what the account saved', async () => {
      await service.alert(USER, CONTEXT, { language: 'th' });
      expect(mockSendEmail.mock.calls[0][3].language).toBe('th');
    });

    it('is the saved language when the sign-in carried none', async () => {
      await service.alert(USER, CONTEXT, {});
      expect(mockSendEmail.mock.calls[0][3].language).toBe('de');
    });

    it('is English when neither says anything', async () => {
      prisma.userPreferences.findUnique.mockResolvedValue(null);
      await service.alert(USER, CONTEXT, {});
      expect(mockSendEmail.mock.calls[0][3].language).toBe('en-US');
    });
  });

  describe('a failure never escapes', () => {
    it('the mail fails', async () => {
      mockSendEmail.mockRejectedValue(new Error('resend is down'));
      await expect(service.alert(USER, CONTEXT, {})).resolves.toBeUndefined();
    });

    it('the database fails: nothing is sent', async () => {
      prisma.loginHistory.create.mockRejectedValue(new Error('db down'));
      await expect(service.alert(USER, CONTEXT, {})).resolves.toBeUndefined();
      expect(mockSendEmail).not.toHaveBeenCalled();
    });

    it('the preferences lookup fails: nothing is sent (as in the monolith)', async () => {
      prisma.userPreferences.findUnique.mockRejectedValue(new Error('db down'));
      await expect(
        service.alert(USER, CONTEXT, { language: 'th' })
      ).resolves.toBeUndefined();
      expect(mockSendEmail).not.toHaveBeenCalled();
    });
  });
});
