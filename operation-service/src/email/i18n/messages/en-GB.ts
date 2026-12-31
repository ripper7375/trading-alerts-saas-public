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
  'resellerWaiting.subject':
    'A customer is waiting for code {sequenceLabel} - DavinTrade',
  'resellerWaiting.heading': 'A customer is waiting',
  'resellerWaiting.body':
    'A customer registered your code **{sequenceLabel}** and is waiting. It activates once DavinTrade confirms your payment.',
  'claimClosed.subject': 'Your code can no longer be activated - DavinTrade',
  'claimClosed.heading': 'Code no longer available',
  'claimClosed.body':
    'The code ending in **{codeLast4}** from the reseller **{partnerHandle}** was cancelled or expired before it was activated. Do not pay for it again. Contact your reseller for a replacement or a refund.',
  'claimClosed.redeem': 'Redeem another code',
  'claimClosed.directory': 'Find this reseller in the Reseller Directory',
  'codeReported.subject': 'A buyer reported a code - DavinTrade',
  'codeReported.heading': 'New code report',
  'codeReported.body': 'Reason: **{kind}**. Reseller name: **{handle}**.',
  'codeReported.open': 'Open the code reports',
  'adminQueue.subject': 'Reseller payments are waiting for you - DavinTrade',
  'adminQueue.heading': 'Waiting for your check',
  'adminQueue.body':
    'Payments to verify: **{pendingPayments}**. Buyers waiting for activation: **{waitingBuyers}**.',
  'adminQueue.open': 'Open the activation queue',
  'codeAppealFiled.subject':
    'A buyer appealed about a reseller code - DavinTrade',
  'codeAppealFiled.heading': 'New appeal',
  'codeAppealFiled.body':
    'A buyer is waiting for your decision. Reseller name: **{handle}**.',
  'codeAppealFiled.open': 'Open the appeals',
  'codeAppealGranted.subject': 'Your appeal was accepted - DavinTrade',
  'codeAppealGranted.heading': 'Your appeal was accepted',
  'codeAppealGranted.body':
    'DavinTrade has issued you a code for **{days}** days of PRO. It is on the redeem page: enter it there to activate.',
  'codeAppealRejected.subject': 'Our answer to your appeal - DavinTrade',
  'codeAppealRejected.heading': 'Our answer to your appeal',
  'codeAppealRejected.body':
    'We could not accept your appeal. The reason is shown on the redeem page.',
  'codeAppeal.redeem': 'Open the redeem page',
};
