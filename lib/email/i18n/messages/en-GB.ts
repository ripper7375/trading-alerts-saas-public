import { enUS, type EmailMessages } from './en-US';

/** British English: the American text, with British spelling where it differs. */
export const enGB: EmailMessages = {
  ...enUS,
  'common.questions':
    'If you have any questions, reply to this email or visit our help centre.',
  'welcome.step3': 'Customise your notification preferences',
  'affiliateWelcome.footer':
    'Payouts are sent via Wise once your balance crosses the monthly minimum. If you have any questions, reply to this email or visit our help centre.',
  'passwordChanged.tip2': 'Review your account for any unauthorised changes',
  'twoFactorDisabled.tip3': 'Review your account for unauthorised changes',
  'payoutDetails.tip3': 'Review your account for unauthorised changes',
  // ── Free sample trial (M3) ──
  'sample.continue':
    'To continue with PRO, redeem a PRO pass from your reseller, or choose a plan.',
  'sample.redeemLink': 'Redeem a PRO pass code',
  'sample.plansLink': 'See plans',
  'sampleStarted.subject': 'Your free PRO sample has started',
  'sampleStarted.heading': 'Welcome to PRO',
  'sampleStarted.body':
    'Your free PRO sample is active. **Days of free PRO:** {days}.',
  'sampleStarted.expires': '**Your free PRO access ends on:** {date}',
  'sampleEnding.subject': 'Your free PRO sample ends on {date}',
  'sampleEnding.heading': 'Your free PRO sample is ending soon',
  'sampleEnding.body': 'Your free PRO sample ends on {date}.',
  'sampleEnding.notice':
    'Your free PRO sample ends on {date}. Redeem a PRO pass from your reseller, or choose a plan.',
};
