/**
 * Email Service Tests
 *
 * Tests for the email service and template generation.
 */

// Mock resend to avoid jsdom MessageChannel issues
jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: {
      send: jest.fn().mockResolvedValue({ id: 'test-id' }),
    },
  })),
}));

import {
  getWelcomeEmail,
  getVerificationEmail,
  getPasswordResetEmail,
  getAlertTriggeredEmail,
  getSubscriptionConfirmationEmail,
  getTrialReminderEmail,
  getUpgradePromptEmail,
} from '@/lib/email/email';

describe('Email Service', () => {
  describe('getWelcomeEmail', () => {
    it('should generate welcome email HTML with user name', () => {
      const html = getWelcomeEmail('John Doe');

      expect(html).toContain('Welcome to Trading Alerts');
      expect(html).toContain('John Doe');
      expect(html).toContain('Go to Dashboard');
    });

    it('should include proper HTML structure', () => {
      const html = getWelcomeEmail('Test User');

      expect(html).toContain('<!DOCTYPE html>');
      // The language is stamped on the document (screen readers, CJK fonts)
      expect(html).toContain('<html lang="en-US">');
      expect(html).toContain('</html>');
      expect(html).toContain('<body');
    });

    it('should escape special characters in name', () => {
      const html = getWelcomeEmail('John <script>alert("xss")</script>');

      // E-mail HTML is not escaped by React: the template does it, so a name
      // can never put markup into a message.
      expect(html).not.toContain('<script>');
      expect(html).toContain('John &lt;script&gt;');
    });
  });

  describe('getVerificationEmail', () => {
    it('should generate verification email with token URL', () => {
      const html = getVerificationEmail(
        'Jane Doe',
        'https://example.com/verify?token=abc123'
      );

      expect(html).toContain('Verify Your Email');
      expect(html).toContain('Jane Doe');
      expect(html).toContain('https://example.com/verify?token=abc123');
    });

    it('should include expiration notice', () => {
      const html = getVerificationEmail('User', 'https://example.com/verify');

      expect(html).toContain('24 hours');
    });
  });

  describe('getPasswordResetEmail', () => {
    it('should generate password reset email with reset URL', () => {
      const html = getPasswordResetEmail(
        'Bob Smith',
        'https://example.com/reset?token=xyz789'
      );

      expect(html).toContain('Reset Your Password');
      expect(html).toContain('Bob Smith');
      expect(html).toContain('https://example.com/reset?token=xyz789');
    });

    it('should include security notice', () => {
      const html = getPasswordResetEmail('User', 'https://example.com/reset');

      expect(html).toContain("didn't request a password reset");
      expect(html).toContain('1 hour');
    });
  });

  describe('getAlertTriggeredEmail', () => {
    it('should generate alert email with all details', () => {
      const html = getAlertTriggeredEmail(
        'Trader',
        'XAUUSD',
        'H1',
        'Price Above $2000',
        2005.5
      );

      expect(html).toContain('Alert Triggered');
      expect(html).toContain('Trader');
      expect(html).toContain('XAUUSD');
      expect(html).toContain('H1');
      expect(html).toContain('Price Above $2000');
      expect(html).toContain('$2005.50');
    });

    it('should include view chart link', () => {
      const html = getAlertTriggeredEmail(
        'User',
        'EURUSD',
        'M15',
        'test',
        1.085
      );

      expect(html).toContain('View Chart');
      expect(html).toContain('EURUSD');
      expect(html).toContain('M15');
    });

    it('should format price with 2 decimal places', () => {
      const html = getAlertTriggeredEmail('User', 'XAUUSD', 'H1', 'test', 2000);

      expect(html).toContain('$2000.00');
    });
  });

  describe('getSubscriptionConfirmationEmail', () => {
    it('should generate PRO subscription email with correct pricing', () => {
      const html = getSubscriptionConfirmationEmail(
        'John Doe',
        'PRO',
        'monthly',
        35
      );

      expect(html).toContain('Subscription Confirmed');
      expect(html).toContain('John Doe');
      expect(html).toContain('PRO');
      // The price passed in (SystemConfig), never a fixed $29
      expect(html).toContain('$35/month');
      expect(html).not.toContain('$29');
      expect(html).toContain('7-Day Free Trial');
    });

    it('should include PRO features (V8)', () => {
      const html = getSubscriptionConfirmationEmail(
        'User',
        'PRO',
        'yearly',
        350
      );

      expect(html).toContain('100 Price Alerts');
      expect(html).toContain('Drawing Engine Line Alerts');
      expect(html).toContain('Multi-Timeframe Visualization');
      expect(html).toContain('$350/year');
    });

    it('should generate FREE subscription email with correct limits (V8)', () => {
      const html = getSubscriptionConfirmationEmail(
        'Jane Doe',
        'FREE',
        'monthly',
        35
      );

      expect(html).toContain('FREE');
      expect(html).toContain('XAUUSD (Gold)');
      expect(html).toContain('M5 and M15');
      expect(html).toContain('Full Indicator Data');
    });

    it('should price the 3-day plan per 3 days and omit the free trial', () => {
      const html = getSubscriptionConfirmationEmail(
        'User',
        'PRO',
        'three_day',
        1.99
      );

      expect(html).toContain('$1.99/3 days');
      expect(html).not.toContain('/month');
      expect(html).not.toContain('7-Day Free Trial');
    });

    it('should not include trial info for FREE plan', () => {
      const html = getSubscriptionConfirmationEmail(
        'User',
        'FREE',
        'monthly',
        35
      );

      expect(html).not.toContain('7-Day Free Trial');
    });
  });

  describe('getTrialReminderEmail', () => {
    it('should generate trial reminder email with days remaining', () => {
      const html = getTrialReminderEmail('John Doe', 3, 35);

      expect(html).toContain('Pro Trial is Ending Soon');
      expect(html).toContain('John Doe');
      expect(html).toContain('3 days');
    });

    it('should show correct pricing', () => {
      const html = getTrialReminderEmail('User', 1, 35);

      expect(html).toContain('$35/month');
      expect(html).not.toContain('$29');
      expect(html).not.toContain('/year'); // no annual plan is sold
    });

    it('should handle singular day', () => {
      const html = getTrialReminderEmail('User', 1, 35);

      expect(html).toContain('1 day');
      expect(html).not.toContain('1 days');
    });
  });

  describe('getUpgradePromptEmail', () => {
    it('should generate upgrade email for alert limit (V8)', () => {
      const html = getUpgradePromptEmail('John Doe', 'alert_limit', 35);

      expect(html).toContain('Upgrade to Pro');
      expect(html).toContain('Pro feature');
      expect(html).toContain('100 price alerts');
    });

    it('should generate upgrade email for symbol limit (V8)', () => {
      const html = getUpgradePromptEmail('User', 'symbol_limit', 35);

      expect(html).toContain('Pro-exclusive features');
      expect(html).toContain('line alerts');
    });

    it('should generate upgrade email for timeframe limit (V8)', () => {
      const html = getUpgradePromptEmail('User', 'timeframe_limit', 35);

      expect(html).toContain('Pro-exclusive features');
      expect(html).toContain('Multi-timeframe visualization');
    });

    it('should generate upgrade email for indicator limit (V8)', () => {
      const html = getUpgradePromptEmail('User', 'indicator_limit', 35);

      expect(html).toContain('Pro-exclusive features');
      expect(html).toContain('alert');
    });

    it('states no API request limit, because none is enforced', () => {
      const html = getUpgradePromptEmail('User', 'alert_limit', 35);

      expect(html).not.toMatch(/API|requests\/hour/);
    });

    it('should include correct pricing and trial info', () => {
      const html = getUpgradePromptEmail('User', 'alert_limit', 35);

      expect(html).toContain('$35/month');
      expect(html).not.toContain('$29');
      expect(html).toContain('7-day free trial');
    });
  });
});
