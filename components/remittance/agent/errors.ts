/** What each refusal of the agent routes tells the agent. */
export function agentError(
  t: (key: string, fallback?: string) => string,
  code: string
): string {
  switch (code) {
    case 'REMITTANCE_2FA_SESSION_REQUIRED':
      return t(
        'ra.e_2fa_session',
        'Sign out and sign in again with your authenticator code, then confirm.'
      );
    case 'TWO_FACTOR_REQUIRED':
      return t('ra.e_2fa_off', 'Turn on two-factor authentication to do this.');
    case 'INVALID_CODE':
    case 'PAYOUT_STEP_UP_REQUIRED':
      return t('ra.e_code', 'Wrong or used authenticator code.');
    case 'STEP_UP_RATE_LIMITED':
    case '429':
      return t('ra.e_rate', 'Too many attempts. Try again later.');
    case 'REMITTANCE_ORDER_STATUS_CONFLICT':
    case 'REMITTANCE_ALREADY_SETTLED':
    case 'NOT_FOUND':
      return t(
        'ra.e_changed',
        'This order has changed. The list is up to date now.'
      );
    case 'REMITTANCE_HIGH_RISK':
      return t(
        'ra.risk_high',
        'High risk. Do not confirm: DavinTrade reviews this one.'
      );
    case 'REMITTANCE_AMOUNT_MATCHES':
      return t(
        'ra.e_amount',
        'That is the amount asked for. Confirm the payment instead.'
      );
    case 'REMITTANCE_INSUFFICIENT_BALANCE':
      return t('ra.e_balance', 'Your balance is not enough for this.');
    case 'REMITTANCE_BELOW_MINIMUM_BATCH':
      return t('ra.e_min', 'The amount is below the minimum top-up.');
    case 'REMITTANCE_TOPUP_DUPLICATE':
      return t('ra.e_dup', 'This transfer has already been reported.');
    case 'INVALID_INPUT':
      return t('ra.e_input', 'Check what you entered.');
    case 'REMITTANCE_PROOF_GONE':
      return t('ra.e_gone', 'The file is no longer stored.');
    default:
      return t('ra.e_generic', 'Something went wrong. Please try again.');
  }
}
