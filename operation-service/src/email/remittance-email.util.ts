// Remittance Agent e-mails (M2b). One sender: the outbox consumer reads a payload
// into a `RemittanceNotice` and this writes it in the recipient's language and
// formats, from ./i18n (the byte-for-byte mirror of the monolith's
// lib/email/i18n/).
//
// A notice holds only what its e-mail may print. The Remittance Fee rate and an
// agent's settlement debit have no field here, so they cannot reach a mail.

import { sendEmail } from './email.util';
import {
  buildRemittanceAccessRevokedEmail,
  buildRemittanceAdminUrgentEmail,
  buildRemittanceAgentAutoPausedEmail,
  buildRemittanceAgentNewProofEmail,
  buildRemittanceAgentSlaWarningEmail,
  buildRemittanceOrderConfirmedEmail,
  buildRemittanceProvisionalNoticeEmail,
  buildRemittanceRenewalReminderEmail,
  type BuiltEmail,
  type EmailLocale,
} from './i18n';
import { localeFor } from './recipient-locale';
import type { EmailResult } from './subscription-email.util';

export type RemittanceNotice =
  | {
      type: 'REMITTANCE_ORDER_CONFIRMED';
      reference: string;
      priceUsd: number;
      durationDays: number;
      expiresAt: Date;
    }
  | {
      type: 'REMITTANCE_RENEWAL_REMINDER';
      priceUsd: number;
      durationDays: number;
      expiresAt: Date;
    }
  | {
      type: 'REMITTANCE_PROVISIONAL_NOTICE';
      reference: string;
      provisionalUntil: Date;
    }
  | { type: 'REMITTANCE_ACCESS_REVOKED'; reference: string }
  | {
      type: 'REMITTANCE_AGENT_NEW_PROOF';
      reference: string;
      slaDeadlineAt: Date;
    }
  | {
      type: 'REMITTANCE_AGENT_SLA_WARNING';
      reference: string;
      slaDeadlineAt: Date;
      final: boolean;
    }
  | { type: 'REMITTANCE_AGENT_AUTO_PAUSED'; reference: string | null }
  | { type: 'REMITTANCE_ADMIN_URGENT'; reference: string };

export function getRemittanceEmailTemplate(
  name: string,
  notice: RemittanceNotice,
  locale: EmailLocale
): BuiltEmail {
  switch (notice.type) {
    case 'REMITTANCE_ORDER_CONFIRMED':
      return buildRemittanceOrderConfirmedEmail(locale, { ...notice, name });
    case 'REMITTANCE_RENEWAL_REMINDER':
      return buildRemittanceRenewalReminderEmail(locale, { ...notice, name });
    case 'REMITTANCE_PROVISIONAL_NOTICE':
      return buildRemittanceProvisionalNoticeEmail(locale, { ...notice, name });
    case 'REMITTANCE_ACCESS_REVOKED':
      return buildRemittanceAccessRevokedEmail(locale, { ...notice, name });
    case 'REMITTANCE_AGENT_NEW_PROOF':
      return buildRemittanceAgentNewProofEmail(locale, { ...notice, name });
    case 'REMITTANCE_AGENT_SLA_WARNING':
      return buildRemittanceAgentSlaWarningEmail(locale, { ...notice, name });
    case 'REMITTANCE_AGENT_AUTO_PAUSED':
      return buildRemittanceAgentAutoPausedEmail(locale, { ...notice, name });
    case 'REMITTANCE_ADMIN_URGENT':
      return buildRemittanceAdminUrgentEmail(locale, { ...notice, name });
  }
}

export async function sendRemittanceEmail(
  email: string,
  name: string,
  notice: RemittanceNotice,
  locale?: EmailLocale
): Promise<EmailResult> {
  const template = getRemittanceEmailTemplate(
    name,
    notice,
    await localeFor(email, locale)
  );
  return sendEmail(email, template.subject, template.html);
}
