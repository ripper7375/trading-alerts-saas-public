/**
 * Signs the proof ticket (Remittance Agent M4b). money-service attaches a proof to an order only
 * on a ticket signed here, after this app has read and checked the file itself
 * (money-service/src/remittance/remittance-proof-ticket.guard.ts verifies it).
 *
 * @module lib/remittance/proof-ticket
 */

import 'server-only';

import jwt from 'jsonwebtoken';

import {
  PROOF_TICKET_AUDIENCE,
  PROOF_TICKET_ISSUER,
  PROOF_TICKET_MIN_SECRET_LENGTH,
  PROOF_TICKET_TTL_SECONDS,
  type ProofTicketClaims,
} from './proof-contract';

/** `null`: no proof can be accepted (the routes answer 503). */
export function proofTicketSecret(
  env: Record<string, string | undefined> = process.env
): string | null {
  const secret = env['REMITTANCE_TICKET_SECRET'];
  return secret && secret.length >= PROOF_TICKET_MIN_SECRET_LENGTH
    ? secret
    : null;
}

export function signProofTicket(
  claims: ProofTicketClaims,
  secret: string
): string {
  return jwt.sign(claims, secret, {
    algorithm: 'HS256',
    issuer: PROOF_TICKET_ISSUER,
    audience: PROOF_TICKET_AUDIENCE,
    subject: claims.userId,
    expiresIn: PROOF_TICKET_TTL_SECONDS,
  });
}
