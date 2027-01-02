/**
 * A short-lived link to the proof of an order (Remittance Agent M4c), for the assigned agent and
 * for administrators. The link opens in a new tab, so the storage host is never an image source of
 * our pages; a PDF downloads instead of rendering.
 *
 * @module lib/remittance/proof-view
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { getSignedObjectUrl } from '@/lib/storage/r2';

export const PROOF_VIEW_SECONDS = 60;

export type ProofView =
  /** No such order, or not this agent's. */
  | { found: false }
  /** `url` is null when there is no file: none was sent, or retention deleted it. */
  | { found: true; url: string | null };

export async function remittanceProofView(where: {
  reference: string;
  assignedAgentId?: string;
}): Promise<ProofView> {
  const order = await prisma.remittanceOrder.findFirst({
    where,
    select: {
      reference: true,
      proofs: {
        where: { r2Key: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { r2Key: true, mimeType: true },
      },
    },
  });
  if (!order) return { found: false };
  const proof = order.proofs[0];
  if (!proof?.r2Key) return { found: true, url: null };

  const url = await getSignedObjectUrl(proof.r2Key, {
    store: 'remittance',
    expiresInSeconds: PROOF_VIEW_SECONDS,
    ...(proof.mimeType === 'application/pdf'
      ? { attachmentFilename: `${order.reference}.pdf` }
      : {}),
  });
  return { found: true, url };
}
