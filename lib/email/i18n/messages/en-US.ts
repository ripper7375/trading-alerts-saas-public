/**
 * The English source of every e-mail text. All 20 locales are typed against
 * this object (`EmailMessages`), so a key missing from any of them fails
 * `tsc`. Text only: no HTML. Markup is limited to `**bold**` and `{placeholder}`;
 * the renderer escapes both the placeholders and the text itself.
 *
 * "DavinTrade" is the brand and stays as it is in every language.
 */
export const enUS = {
  // ── Shared ────────────────────────────────────────────────────────────────
  'common.greeting': 'Hi {name},',
  'common.userFallback': 'User',
  'common.questions':
    'If you have any questions, reply to this email or visit our help center.',
  'common.signature': 'The {app} Team',
  'common.needHelpContact': 'Need help? Contact us at {email}',
  'common.needHelpReply':
    'Need help? Reply to this email or contact us at {email}',
  'common.securityAlertsNote':
    "You're receiving this email because you have security alerts enabled.",
  'common.manageNotifications': 'Manage notification preferences',

  'label.time': 'Time:',
  'label.location': 'Location:',
  'label.ipAddress': 'IP Address:',
  'label.device': 'Device:',
  'label.browser': 'Browser:',
  'label.os': 'Operating System:',

  'value.unknown': 'Unknown',
  'value.unknownLocation': 'Unknown location',
  'value.device.desktop': 'Desktop',
  'value.device.mobile': 'Mobile',
  'value.device.tablet': 'Tablet',

  'billing.perMonth': '{price}/month',
  'billing.perYear': '{price}/year',
  'billing.perThreeDays': '{price}/3 days',
  'billing.perFourMonths': '{price}/4 months',

  'security.changePassword': 'Change your password immediately',
  'security.secureButton': 'Secure My Account',

  'freeTier.xauusd': 'XAUUSD (Gold) on M5 and M15',
  'freeTier.marketData': 'Full market data and indicator overlays',
  'freeTier.noAlerts': 'No price alerts (PRO feature)',

  // ── Welcome (sent once the address is verified) ───────────────────────────
  'welcome.title': 'Welcome to DavinTrade',
  'welcome.heading': 'Welcome to DavinTrade, {name}!',
  'welcome.body':
    "Your account has been created successfully. You're now ready to set up your first price alert!",
  'welcome.getStarted': 'Get Started:',
  'welcome.step1': 'Open the XAUUSD chart on M5 or M15',
  'welcome.step2': 'Explore channel and structure overlays',
  'welcome.step3': 'Customize your notification preferences',
  'welcome.button': 'Go to Workbench',
  'welcome.subject': 'Welcome to DavinTrade!',

  // ── Affiliate welcome ─────────────────────────────────────────────────────
  'affiliateWelcome.title': 'Welcome to the Affiliate Program',
  'affiliateWelcome.heading': "You're an Affiliate Partner, {name}!",
  'affiliateWelcome.body':
    "Your affiliate account is active. We've generated your first {count} referral codes — they're ready in your dashboard now.",
  'affiliateWelcome.button': 'Go to Affiliate Dashboard',
  'affiliateWelcome.footer':
    'Payouts are sent via Wise once your balance crosses the monthly minimum. If you have any questions, reply to this email or visit our help center.',
  'affiliateWelcome.subject': "You're an Affiliate Partner - DavinTrade",

  // ── Verify e-mail address ─────────────────────────────────────────────────
  'verify.heading': 'Verify Your Email Address',
  'verify.body':
    'Hi {name}, please click the button below to verify your email address and activate your account.',
  'verify.button': 'Verify Email Address',
  'verify.ignore':
    "If you didn't create an account with DavinTrade, you can safely ignore this email.",
  'verify.expiry': 'This link will expire in 24 hours.',
  'verify.subject': 'Verify Your Email - DavinTrade',

  // ── Reset password ────────────────────────────────────────────────────────
  'reset.heading': 'Reset Your Password',
  'reset.body':
    'Hi {name}, we received a request to reset your password. Click the button below to create a new password.',
  'reset.button': 'Reset Password',
  'reset.ignore':
    "If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.",
  'reset.expiry': 'This link will expire in 1 hour.',
  'reset.subject': 'Reset Your Password - DavinTrade',

  // ── New device sign-in ────────────────────────────────────────────────────
  'newDevice.signedOut':
    'As a result of this sign-in, we signed out these devices: {devices}',
  'newDevice.heading': 'New Device Login Detected',
  'newDevice.body':
    'Hi {name}, we noticed a login to your DavinTrade account from a new device:',
  'newDevice.ifYou':
    '**If this was you:** No action is needed. You can safely ignore this email.',
  'newDevice.ifNotYou':
    "**If this wasn't you:** Someone may have access to your account. We recommend:",
  'newDevice.tip2': 'Review your active sessions and sign out unknown devices',
  'newDevice.tip3': 'Enable two-factor authentication for added security',
  'newDevice.subject': 'Security Alert: New Device Login Detected',

  // ── Password changed ──────────────────────────────────────────────────────
  'passwordChanged.heading': 'Password Changed Successfully',
  'passwordChanged.body':
    'Hi {name}, your DavinTrade account password was changed.',
  'passwordChanged.ifYou':
    '**If you made this change:** No action is needed. Your account is secure.',
  'passwordChanged.ifNotYou':
    "**If you didn't make this change:** Your account may be compromised. Please:",
  'passwordChanged.tip1':
    'Reset your password immediately using the "Forgot Password" feature',
  'passwordChanged.tip2': 'Review your account for any unauthorized changes',
  'passwordChanged.tip3': 'Contact our support team if you need assistance',
  'passwordChanged.subject': 'Security Alert: Password Changed',

  // ── Two-factor authentication enabled ─────────────────────────────────────
  'twoFactorEnabled.heading': 'Two-Factor Authentication Enabled',
  'twoFactorEnabled.body':
    'Hi {name}, two-factor authentication has been successfully enabled on your DavinTrade account.',
  'twoFactorEnabled.remindersHeading': 'Important Reminders:',
  'twoFactorEnabled.reminder1': 'Keep your backup codes in a safe place',
  'twoFactorEnabled.reminder2': "You'll need your authenticator app to sign in",
  'twoFactorEnabled.reminder3':
    'If you lose access to your authenticator, use a backup code',
  'twoFactorEnabled.ifNotYou':
    "**If you didn't enable 2FA:** Your account may be compromised. Please contact support immediately.",
  'twoFactorEnabled.button': 'Manage Security Settings',
  'twoFactorEnabled.subject':
    'Security Alert: Two-Factor Authentication Enabled',

  // ── Two-factor authentication disabled ────────────────────────────────────
  'twoFactorDisabled.heading': 'Two-Factor Authentication Disabled',
  'twoFactorDisabled.body':
    'Hi {name}, two-factor authentication has been disabled on your DavinTrade account.',
  'twoFactorDisabled.warning':
    'Your account is now less secure without two-factor authentication.',
  'twoFactorDisabled.ifYou':
    '**If you disabled 2FA:** We recommend re-enabling it for maximum security.',
  'twoFactorDisabled.ifNotYou':
    "**If you didn't disable 2FA:** Your account may be compromised. Please:",
  'twoFactorDisabled.tip2': 'Re-enable two-factor authentication',
  'twoFactorDisabled.tip3': 'Review your account for unauthorized changes',
  'twoFactorDisabled.subject':
    'Security Alert: Two-Factor Authentication Disabled',

  // ── Payout details added or changed (affiliate payouts) ──────────────────
  'payoutDetails.heading': 'Payout Details Changed',
  'payoutDetails.body':
    'Hi {name}, payout details were added or changed on your DavinTrade affiliate account.',
  'payoutDetails.resellerBody':
    'Hi {name}, payout details were added or changed on your DavinTrade reseller account.',
  'payoutDetails.resellerDashboard': 'Open your reseller dashboard',
  'payoutDetails.holdLabel': 'Payouts on hold until:',
  'payoutDetails.hold':
    'For your protection, payouts to these details are on hold for {hours} hours. Your earnings are safe and will be paid once the hold ends.',
  'payoutDetails.ifYou': '**If you made this change:** no action is needed.',
  'payoutDetails.ifNotYou':
    "**If you didn't make this change:** your account may be compromised. Please:",
  'payoutDetails.tip2': 'Contact our support team before the hold ends',
  'payoutDetails.tip3': 'Review your account for unauthorized changes',
  'payoutDetails.subject': 'Security Alert: Your Payout Details Were Changed',

  // ── Account deletion (confirm or cancel) ──────────────────────────────────
  'accountDeletion.heading': 'Confirm Your Account Deletion',
  'accountDeletion.body':
    'Hi {name}, we received a request to permanently delete your DavinTrade account.',
  'accountDeletion.confirmIntro':
    '**To go ahead,** confirm the deletion with the button below. This cannot be undone.',
  'accountDeletion.confirmButton': 'Confirm Account Deletion',
  'accountDeletion.cancelIntro':
    "**If you changed your mind, or this wasn't you,** cancel the request instead:",
  'accountDeletion.cancelButton': 'Cancel Deletion Request',
  'accountDeletion.expiry':
    'These links expire on {date}. Anyone with these links can act on your request, so please do not forward this email.',
  'accountDeletion.subject': 'Confirm Your Account Deletion - DavinTrade',

  // ── Subscription confirmed ────────────────────────────────────────────────
  'subscription.heading': 'Subscription Confirmed!',
  'subscription.body': 'Hi {name}, your **{plan}** subscription is now active.',
  'subscription.planDetails': 'Plan Details',
  'subscription.tier': 'Tier:',
  'subscription.billing': 'Billing:',
  'subscription.trial':
    'Free trial: Your card will not be charged until your trial ends.',
  'subscription.carried':
    'You still had days left on your earlier plan or trial. They are kept: your new payment starts after them. **Days carried over:** {days}. **Your PRO now runs until:** {date}.',
  'subscription.proHeading': 'What You Get with Pro:',
  'subscription.pro1': '**100 Price Alerts**',
  'subscription.pro2':
    '**Drawing Engine Line Alerts** - Draw a line on the chart, get alerted when price touches it',
  'subscription.pro3':
    '**Multi-Timeframe Visualization** - Overlay M5 structure on M15 charts',
  'subscription.pro4':
    '**Exclusive XAUUSD Insights** - Full M5/M15 indicator data (all 79 columns)',
  'subscription.freeHeading': 'Your Free Plan Includes:',
  'subscription.free1': '**XAUUSD (Gold)** - M5 and M15 charts',
  'subscription.free2': '**Full Indicator Data** - Same market data as Pro',
  'subscription.upgradeLead':
    '{link} for alerts, line alerts, and multi-timeframe view!',
  'subscription.upgradeLink': 'Upgrade to Pro',
  'subscription.subject': '{plan} Subscription Confirmed',

  // ── Subscription cancelled (user-initiated, effective now) ────────────────
  'cancellation.heading': 'Subscription Cancelled',
  'cancellation.body': 'Your {app} PRO subscription has been cancelled.',
  'cancellation.freeAccess': 'You now have FREE tier access:',
  'cancellation.changedMind': 'Changed your mind?',
  'cancellation.upgradeAgain':
    'You can upgrade again anytime to regain access to all PRO features.',
  'cancellation.button': 'View Pricing',
  'cancellation.thanks': 'Thank you for trying PRO!',
  'cancellation.subject': 'Your PRO subscription has been cancelled',

  // ── Payment failed ────────────────────────────────────────────────────────
  'paymentFailed.heading': 'Payment Failed',
  'paymentFailed.body':
    "We couldn't process your payment for {app} PRO ({amount}).",
  'paymentFailed.reason': '**Reason:** {reason}',
  'paymentFailed.action':
    '**Please update your payment method within 3 days** to keep your PRO access.',
  'paymentFailed.monthlyAtRisk':
    'Keep your monthly plan: pay the open invoice or update your card. If the plan is cancelled, you may not be able to return to monthly billing.',
  'paymentFailed.button': 'Update Payment Method',
  'paymentFailed.downgrade':
    'If not resolved, your account will be downgraded to the FREE tier.',
  'paymentFailed.subject': 'Payment Failed - Action Required',

  // ── Payment receipt ───────────────────────────────────────────────────────
  'receipt.title': 'Payment Receipt',
  'receipt.heading': 'Payment Successful',
  'receipt.body': 'Your payment was successful!',
  'receipt.description': 'Description',
  'receipt.descriptionValue': '{app} PRO - Monthly',
  'receipt.amount': 'Amount',
  'receipt.date': 'Date',
  'receipt.nextBilling': 'Next billing date',
  'receipt.button': 'Download Invoice',
  'receipt.thanks': 'Thank you for being a PRO member!',
  'receipt.subject': 'Payment Receipt - {app} PRO',

  // ── Subscription cancelled (access continues until the period ends) ───────
  'canceled.heading': 'Subscription Canceled',
  'canceled.body': 'Your **{plan}** subscription has been canceled.',
  'canceled.accessUntil': '**Access Until:** {date}',
  'canceled.accessNote': "You'll continue to have {plan} access until {date}.",
  'canceled.afterwards':
    'After that, your account will revert to the **Free** plan with:',
  'canceled.reactivate': 'Changed your mind? {link}',
  'canceled.reactivateLink': 'Reactivate your subscription',
  'canceled.subject': 'Subscription Canceled - DavinTrade',

  // ── Subscription resumed (a scheduled cancellation was withdrawn) ──
  'resumed.heading': 'Subscription Resumed',
  'resumed.body': 'Your **{plan}** subscription will continue.',
  'resumed.nextBilling': '**Next Billing Date:** {date}',
  'resumed.note':
    'Your cancellation has been withdrawn. You keep full {plan} access and your subscription renews automatically on {date}.',
  'resumed.manage': 'You can review your subscription at any time. {link}',
  'resumed.manageLink': 'Open billing settings',
  'resumed.subject': 'Your {plan} subscription will continue - DavinTrade',

  // ── Plan change: upgraded to yearly, switch to monthly scheduled (S3) ──
  'upgraded.heading': 'Switched to Yearly Billing',
  'upgraded.body': 'Your **{plan}** subscription now bills yearly.',
  'upgraded.charged': '**Charged today:** {amount}',
  'upgraded.price': '**Yearly price:** {price}',
  'upgraded.nextBilling': '**Next billing date:** {date}',
  'upgraded.firstCharge': '**First charge:** {date}',
  'upgraded.note':
    "Today's charge is the yearly price minus the credit for the unused part of your current monthly period.",
  'upgraded.trialNote':
    'Your free trial continues and nothing was charged today. Your first charge, at the yearly price, is on {date}.',
  'upgraded.subject': 'You are now on yearly billing - DavinTrade',
  'switchScheduled.heading': 'Switch to Monthly Billing Scheduled',
  'switchScheduled.body':
    'Your **{plan}** subscription will switch to monthly billing on {date}.',
  'switchScheduled.date': '**Switch date:** {date}',
  'switchScheduled.price': '**Monthly price from then:** {price}',
  'switchScheduled.note':
    'You keep your yearly access until {date}. Nothing is charged or refunded now, and there is no credit for the current year.',
  'switchScheduled.keep':
    'Changed your mind? You can keep yearly billing before then. {link}',
  'switchScheduled.subject':
    'Your switch to monthly billing is scheduled - DavinTrade',
  'planChange.manage': 'You can review your subscription at any time. {link}',
  'planChange.manageLink': 'Open billing settings',

  // ── Affiliate commission ──────────────────────────────────────────────────
  'commission.heading': 'Commission Earned!',
  'commission.body':
    "Great news! Your affiliate code was just used and you've earned a commission.",
  'commission.codeUsed': 'Code Used',
  'commission.earned': 'Commission Earned',
  'commission.total': 'Total Earnings',
  'commission.rate': '**Commission Rate:** {percent}% of subscription revenue',
  'commission.button': 'View Dashboard',
  'commission.subject': 'Commission Earned! {amount} - {app}',
  // ── Payment reminders (WP-B4) ──

  'trialEnding.subject': 'Your free trial ends on {date}',
  'trialEnding.heading': 'Your free trial is ending',
  'trialEnding.body': 'Your free PRO trial ends on {date}.',
  'trialEnding.pay':
    'To keep PRO, pay by bank transfer or PromptPay before then. The payment page shows the current amount.',
  'trialEnding.bonus':
    'If you transfer before your trial ends, you get one extra month free.',
  'trialEnding.notice':
    'Your free PRO trial ends on {date}. Pay by bank transfer or PromptPay before then to keep PRO.',
  'renewal.subject': 'Your PRO access ends on {date}',
  'renewal.heading': 'Time to renew your PRO access',
  'renewal.body':
    'Your prepaid PRO access ends on {date}. It does not renew automatically.',
  'renewal.pay':
    'To continue, pay by bank transfer or PromptPay. The new period starts when this one ends, so you lose no days by paying early.',
  'renewal.notice':
    'Your PRO access ends on {date}. Renew by bank transfer or PromptPay; you lose no days by paying early.',
  'reminder.otherwise':
    'If you do nothing, your account returns to the FREE plan. Nothing is charged.',
  'reminder.payLink': 'Open the payment page',
  'resellerRedeemed.subject': 'Your PRO pass is active - DavinTrade',
  'resellerRedeemed.heading': 'PRO Pass Activated',
  'resellerRedeemed.body':
    'Your code was redeemed and **{days} days** of PRO were added to your account.',
  'resellerRedeemed.expires': '**Your PRO pass is active until:** {expiresAt}',
  'resellerRedeemed.manageLink': 'Open billing settings',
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
  // ── Account suspension (UB-4d) ──
  'suspension.subject': 'Your account is suspended - DavinTrade',
  'suspension.heading': 'Your account is suspended',
  'suspension.body':
    'We suspended this account because of activity that may break our terms or put the service at risk.',
  'suspension.review': 'You can ask for a review: sign in on the page below.',
  'caseMail.signIn': 'Sign in',
  'caseMail.reference': 'Reference: {ref}',
  'appealReceived.subject': 'We received your appeal - DavinTrade',
  'appealReceived.heading': 'We received your appeal',
  'appealReceived.body':
    'A person will review it. We aim to do this within 3 days.',
  'appealKept.subject': 'We reviewed your appeal - DavinTrade',
  'appealKept.heading': 'We reviewed your appeal',
  'appealKept.body':
    'The suspension stays. If you have questions, write to {email} and quote {ref}.',
  'accessRestored.subject': 'Your access is restored - DavinTrade',
  'accessRestored.heading': 'Your access is restored',
  'accessRestored.body':
    'We reviewed your account and restored access. Please sign in again.',
  'accountClosed.subject': 'Your account is closed - DavinTrade',
  'accountClosed.heading': 'Your account is closed',
  'accountClosed.body':
    'After review we have permanently closed this account. If you believe this is a mistake, write to {email} and quote {ref}.',
  // ── Remittance Agent (M2b) ──
  'remitConfirmed.subject': 'Your {days}-day PRO pass is active - DavinTrade',
  'remitConfirmed.heading': 'Payment confirmed',
  'remitConfirmed.body':
    'We confirmed your payment for order **{reference}**. Your **{days}-day** PRO pass is active.',
  'remitConfirmed.price': '**Pass price:** {price}',
  'remitConfirmed.expires': '**Your PRO access is active until:** {date}',
  'remitRenewal.subject': 'Your PRO pass ends on {date}',
  'remitRenewal.heading': 'Time to renew your PRO pass',
  'remitRenewal.body':
    'Your PRO pass ends on {date}. It does not renew automatically.',
  'remitRenewal.price':
    'A new {days}-day pass currently costs {price}. If you renew before it ends, the new days are added after your current ones.',
  'remitRenewal.button': 'Renew your pass',
  'remitProvisional.subject':
    'Your PRO pass is active while we finish checking - DavinTrade',
  'remitProvisional.heading': 'Your PRO pass is active for now',
  'remitProvisional.body':
    'Your PRO pass for order **{reference}** is active, and we are still finishing the check of your payment.',
  'remitProvisional.limits':
    'Until {date}, some heavy features are limited, such as AI requests, connecting more devices and bulk exports.',
  'remitProvisional.noRepay':
    'You do not need to pay again. Please keep your payment receipt.',
  'remitRevoked.subject': 'Your PRO pass has been withdrawn - DavinTrade',
  'remitRevoked.heading': 'PRO pass withdrawn',
  'remitRevoked.body':
    'We reviewed order **{reference}** and could not confirm that the payment arrived. The PRO days from this order have been removed.',
  'remitRevoked.contact':
    'If you believe this is a mistake, write to {email} and quote {reference}.',
  'remitAgent.open': 'Open your agent dashboard',
  'remitNewProof.subject': 'New payment to verify: {reference} - DavinTrade',
  'remitNewProof.heading': 'New payment to verify',
  'remitNewProof.body':
    'A customer uploaded a payment proof for order **{reference}**.',
  'remitNewProof.action':
    'Check your bank app, then confirm receipt by **{deadline}**. If your bank is still clearing the money, mark the order as Pending Clearing.',
  'remitNewProof.queue':
    'Confirming on time keeps new customer orders coming to you.',
  'remitSlaReminder.subject':
    'Reminder: order {reference} is waiting for you - DavinTrade',
  'remitSlaReminder.heading': 'An order is waiting for you',
  'remitSlaReminder.body':
    'Order **{reference}** is still waiting. Check your bank app and confirm receipt by **{deadline}** so your queue slot stays active.',
  'remitSlaFinal.subject':
    'Final warning: confirm order {reference} - DavinTrade',
  'remitSlaFinal.heading': 'Final warning',
  'remitSlaFinal.body':
    'If you do not confirm receipt of order **{reference}** by **{deadline}**, or mark it Pending Clearing for a slow bank transfer, your account will be paused automatically.',
  'remitSlaFinal.loss':
    'Future customer orders, and their Remittance Fee, will then go to other active agents in your country.',
  'remitPaused.subject': 'Your agent account is paused - DavinTrade',
  'remitPaused.heading': 'Your agent account is paused',
  'remitPaused.body':
    'New customer orders, and their Remittance Fees, are now going to other active agents in your country.',
  'remitPaused.resume':
    'This continues until your pending orders are resolved and your account is resumed. Open your dashboard to answer them.',
  'remitAdmin.subject':
    'Urgent: remittance order {reference} needs a decision - DavinTrade',
  'remitAdmin.heading': 'Urgent remittance order',
  'remitAdmin.body': 'Order **{reference}** needs an admin decision now.',
  'remitAdmin.open': 'Open the remittance admin',
} as const;

export type EmailMessageKey = keyof typeof enUS;

/** The shape every locale file must fill completely. */
export type EmailMessages = Record<EmailMessageKey, string>;
