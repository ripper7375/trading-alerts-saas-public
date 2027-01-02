/**
 * The payload validators of the eight Remittance Agent events (M2b). This is the
 * contract money-service emits against; `aggregateId` is always the recipient's
 * `User.id` (the buyer, the agent, or one administrator: one event each).
 *
 * Only the values read here can reach an e-mail. Anything else in a payload (a
 * fee rate, a settlement debit, a bank detail) is ignored.
 */

import type { RemittanceNotice } from '../email/remittance-email.util';

type Payload = Record<string, unknown>;

/** `RMT-<CC>-<YYYYMMDD>-<RANDOM>` (design §3.3, step 4). */
const ORDER_REFERENCE = /^RMT-[A-Z]{2}-\d{8}-[A-Z0-9]{4,16}$/;

function referenceOf(payload: Payload): string | null {
  const value = payload['reference'];
  return typeof value === 'string' && ORDER_REFERENCE.test(value)
    ? value
    : null;
}

function dateOf(payload: Payload, key: string): Date | null {
  const value = payload[key];
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The retail price of the pass and its length in days: both or neither. */
function passOf(
  payload: Payload
): { priceUsd: number; durationDays: number } | null {
  const priceUsd = payload['priceUsd'];
  const durationDays = payload['durationDays'];
  if (
    typeof priceUsd !== 'number' ||
    !Number.isFinite(priceUsd) ||
    priceUsd <= 0 ||
    typeof durationDays !== 'number' ||
    !Number.isInteger(durationDays) ||
    durationDays < 1 ||
    durationDays > 365
  ) {
    return null;
  }
  return { priceUsd, durationDays };
}

const READERS = {
  REMITTANCE_ORDER_CONFIRMED: (payload) => {
    const reference = referenceOf(payload);
    const pass = passOf(payload);
    const expiresAt = dateOf(payload, 'expiresAt');
    return reference && pass && expiresAt
      ? {
          type: 'REMITTANCE_ORDER_CONFIRMED',
          reference,
          ...pass,
          expiresAt,
        }
      : null;
  },
  REMITTANCE_RENEWAL_REMINDER: (payload) => {
    const pass = passOf(payload);
    const expiresAt = dateOf(payload, 'expiresAt');
    return pass && expiresAt
      ? { type: 'REMITTANCE_RENEWAL_REMINDER', ...pass, expiresAt }
      : null;
  },
  REMITTANCE_PROVISIONAL_NOTICE: (payload) => {
    const reference = referenceOf(payload);
    const provisionalUntil = dateOf(payload, 'provisionalUntil');
    return reference && provisionalUntil
      ? {
          type: 'REMITTANCE_PROVISIONAL_NOTICE',
          reference,
          provisionalUntil,
        }
      : null;
  },
  REMITTANCE_ACCESS_REVOKED: (payload) => {
    const reference = referenceOf(payload);
    return reference ? { type: 'REMITTANCE_ACCESS_REVOKED', reference } : null;
  },
  REMITTANCE_AGENT_NEW_PROOF: (payload) => {
    const reference = referenceOf(payload);
    const slaDeadlineAt = dateOf(payload, 'slaDeadlineAt');
    return reference && slaDeadlineAt
      ? { type: 'REMITTANCE_AGENT_NEW_PROOF', reference, slaDeadlineAt }
      : null;
  },
  REMITTANCE_AGENT_SLA_WARNING: (payload) => {
    const reference = referenceOf(payload);
    const slaDeadlineAt = dateOf(payload, 'slaDeadlineAt');
    const level = payload['level'];
    return reference &&
      slaDeadlineAt &&
      (level === 'REMINDER' || level === 'FINAL')
      ? {
          type: 'REMITTANCE_AGENT_SLA_WARNING',
          reference,
          slaDeadlineAt,
          final: level === 'FINAL',
        }
      : null;
  },
  // A pause need not come from one order (ledger drift, say): no reference is fine.
  REMITTANCE_AGENT_AUTO_PAUSED: (payload) => ({
    type: 'REMITTANCE_AGENT_AUTO_PAUSED',
    reference: referenceOf(payload),
  }),
  REMITTANCE_ADMIN_URGENT: (payload) => {
    const reference = referenceOf(payload);
    return reference ? { type: 'REMITTANCE_ADMIN_URGENT', reference } : null;
  },
} satisfies Record<
  RemittanceNotice['type'],
  (payload: Payload) => RemittanceNotice | null
>;

export function isRemittanceEvent(
  eventType: string
): eventType is RemittanceNotice['type'] {
  return Object.prototype.hasOwnProperty.call(READERS, eventType);
}

/** The notice of a Remittance event, or null when its payload is unusable. */
export function remittanceNoticeOf(
  eventType: RemittanceNotice['type'],
  payload: Payload
): RemittanceNotice | null {
  return READERS[eventType](payload);
}

/**
 * True when the date a notice asks the reader to act before, or says something
 * holds until, has passed: delivered now it would only be wrong. A confirmation,
 * a revocation, a pause and an admin alert are always still true.
 */
export function isStaleNotice(notice: RemittanceNotice, now: number): boolean {
  switch (notice.type) {
    case 'REMITTANCE_RENEWAL_REMINDER':
      return notice.expiresAt.getTime() <= now;
    case 'REMITTANCE_PROVISIONAL_NOTICE':
      return notice.provisionalUntil.getTime() <= now;
    case 'REMITTANCE_AGENT_NEW_PROOF':
    case 'REMITTANCE_AGENT_SLA_WARNING':
      return notice.slaDeadlineAt.getTime() <= now;
    default:
      return false;
  }
}

/** Reminders, which a banned account does not get (user-ban design §9.3). */
export function isRemittanceReminder(notice: RemittanceNotice): boolean {
  return (
    notice.type === 'REMITTANCE_RENEWAL_REMINDER' ||
    notice.type === 'REMITTANCE_AGENT_SLA_WARNING'
  );
}
