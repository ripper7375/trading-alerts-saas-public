/**
 * The proof ticket the web app signs and money-service verifies (Remittance Agent M4b, design
 * rev 5.3, section 3.3 step 5). The block between the SHARED markers is byte-identical with
 * money-service/src/remittance/remittance-proof-contract.ts
 * (__tests__/lib/remittance/twins.test.ts).
 *
 * @module lib/remittance/proof-contract
 */

// SHARED-BEGIN (byte-identical in lib/remittance/proof-contract.ts and money-service/src/remittance)

export const PROOF_TICKET_HEADER = 'X-Remittance-Proof-Ticket';
export const PROOF_TICKET_ISSUER = 'davintrade-web';
export const PROOF_TICKET_AUDIENCE = 'money-service:remittance-proof';
/** A ticket lives this long; one signed with a longer life is refused. */
export const PROOF_TICKET_TTL_SECONDS = 5 * 60;
/** A shorter `REMITTANCE_TICKET_SECRET` counts as not set. */
export const PROOF_TICKET_MIN_SECRET_LENGTH = 32;

/** The largest file a proof may be, as uploaded. */
export const PROOF_MAX_BYTES = 5_242_880;

export const PROOF_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const PROOF_PURPOSES = ['CUSTOMER_PROOF', 'LATE_PROOF'] as const;

export type ProofPurpose = (typeof PROOF_PURPOSES)[number];

/** A proof may still arrive this long after the payment time ran out. */
export const LATE_PROOF_WINDOW_MS = 24 * 60 * 60 * 1000;

/** What the web app states, and money-service takes from nowhere else. */
export interface ProofTicketClaims {
  orderId: string;
  userId: string;
  intentId: string;
  /** The stored object, after inspection. */
  objectKey: string;
  mimeType: (typeof PROOF_MIME_TYPES)[number];
  byteSize: number;
  sha256Hash: string;
  metadataFlags: {
    softwareTag: string | null;
    producer: string | null;
    creator: string | null;
    editorTag: boolean;
    /** The customer says they paid before this order existed. */
    declaredBeforeOrder: boolean;
  };
  purpose: ProofPurpose;
  referenceIdRaw: string;
  referenceIdNormalized: string;
  /** ISO 8601, as are the other times. */
  declaredPaidAt: string;
  consentAt: string;
}

// SHARED-END
