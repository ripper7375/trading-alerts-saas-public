/**
 * The second door of `proof-attached` (Milestone 4b, design rev 5.3, section 3.3 step 5). This
 * service has a public address, so the customer's session is not enough: the call must also carry a
 * five-minute ticket the web app signed (HS256, `REMITTANCE_TICKET_SECRET`) after reading and
 * checking the uploaded file itself. The ticket names the customer, the order, the upload and what
 * was stored; the request body is not read.
 *
 * Anything wrong with a ticket is the same 403. A missing or short secret is a 503: closed.
 *
 * Goes after JwtAuthGuard, which sets `request.user`.
 *
 * @module remittance/remittance-proof-ticket.guard
 */

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { jwtVerify } from 'jose';
import { z } from 'zod';

import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { logger } from '../common/logger.util';

import {
  PROOF_MAX_BYTES,
  PROOF_MIME_TYPES,
  PROOF_PURPOSES,
  PROOF_TICKET_AUDIENCE,
  PROOF_TICKET_HEADER,
  PROOF_TICKET_ISSUER,
  PROOF_TICKET_MIN_SECRET_LENGTH,
  PROOF_TICKET_TTL_SECONDS,
  type ProofTicketClaims,
} from './remittance-proof-contract';

const CLOCK_TOLERANCE_SECONDS = 10;

export interface ProofRequest extends AuthenticatedRequest {
  proofTicket: ProofTicketClaims;
}

const id = z.string().min(1).max(64);
const tag = z.string().max(200).nullable();
const time = z.string().datetime();

const claimsSchema: z.ZodType<ProofTicketClaims> = z.object({
  orderId: id,
  userId: id,
  intentId: id,
  // Only an inspected object is ever attached, never one from the staging prefix.
  objectKey: z
    .string()
    .regex(
      /^remittance-proofs\/\d{4}-\d{2}\/[A-Za-z0-9_-]+\/[A-Za-z0-9-]+\.(jpg|png|webp|pdf)$/
    ),
  mimeType: z.enum(PROOF_MIME_TYPES),
  byteSize: z.number().int().positive().max(PROOF_MAX_BYTES),
  sha256Hash: z.string().regex(/^[0-9a-f]{64}$/),
  metadataFlags: z.object({
    softwareTag: tag,
    producer: tag,
    creator: tag,
    editorTag: z.boolean(),
    declaredBeforeOrder: z.boolean(),
  }),
  purpose: z.enum(PROOF_PURPOSES),
  referenceIdRaw: z.string().min(1).max(64),
  referenceIdNormalized: z.string().regex(/^[A-Z0-9]{4,64}$/),
  declaredPaidAt: time,
  consentAt: time,
});

const refused = () =>
  new ForbiddenException({
    error: 'This proof cannot be accepted',
    code: 'REMITTANCE_PROOF_TICKET_INVALID',
  });

@Injectable()
export class RemittanceProofTicketGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ProofRequest>();
    const secret = process.env['REMITTANCE_TICKET_SECRET'];
    if (!secret || secret.length < PROOF_TICKET_MIN_SECRET_LENGTH) {
      logger.error('[Remittance] REMITTANCE_TICKET_SECRET is not set');
      throw new ServiceUnavailableException({
        error: 'Proof upload is not available right now',
        code: 'REMITTANCE_PROOF_UNAVAILABLE',
      });
    }
    const header = request.headers[PROOF_TICKET_HEADER.toLowerCase()];
    const userId = request.user?.id;
    if (typeof header !== 'string' || header === '' || !userId) {
      throw refused();
    }
    request.proofTicket = await this.verify(header, secret, userId);
    return true;
  }

  private async verify(
    token: string,
    secret: string,
    userId: string
  ): Promise<ProofTicketClaims> {
    let payload: Record<string, unknown>;
    try {
      ({ payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
        algorithms: ['HS256'],
        issuer: PROOF_TICKET_ISSUER,
        audience: PROOF_TICKET_AUDIENCE,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
      }));
    } catch {
      throw refused();
    }
    const { sub, iat, exp } = payload;
    const claims = claimsSchema.safeParse(payload);
    if (
      !claims.success ||
      typeof iat !== 'number' ||
      typeof exp !== 'number' ||
      exp - iat > PROOF_TICKET_TTL_SECONDS ||
      sub !== userId ||
      claims.data.userId !== userId
    ) {
      throw refused();
    }
    return claims.data;
  }
}
