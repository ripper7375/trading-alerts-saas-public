/**
 * The buyer's payment slip on a problem case (step 4.5): their proof that they paid the reseller.
 * Private storage, read by admins only, deleted 90 days after the case closes (`retention.ts`).
 * It can be replaced only until the appeal is sent: the admin judges the image it was sent with.
 *
 * @module lib/reseller/problem-slips
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import { LIVE_CASE_STATUSES, type CaseStatus } from './problem-cases';
import {
  RESELLER_PREFIXES,
  checkSlipImage,
  deleteResellerObject,
  putResellerObject,
  sha16,
  slipSha256,
} from './storage';

export async function attachSlip(input: {
  caseId: string;
  userId: string;
  bytes: Uint8Array;
  now?: Date;
}): Promise<void> {
  const { caseId, userId, bytes } = input;
  const now = input.now ?? new Date();

  const found = await prisma.resellerProblemCase.findFirst({
    where: { id: caseId, buyerUserId: userId },
    select: {
      status: true,
      slipKey: true,
      slipSha256: true,
      slipUploadedAt: true,
    },
  });
  if (!found) throw new AdminApiError(404, 'NOT_FOUND', 'Case not found');
  if (!LIVE_CASE_STATUSES.includes(found.status as CaseStatus)) {
    throw new AdminApiError(409, 'CASE_CLOSED', 'This case is closed');
  }
  if (found.status !== 'OPEN') {
    throw new AdminApiError(
      409,
      'SLIP_LOCKED',
      'The slip cannot change after the appeal is sent'
    );
  }

  const image = checkSlipImage(bytes);
  if (!image.ok) {
    throw image.reason === 'TOO_LARGE'
      ? new AdminApiError(413, 'FILE_TOO_LARGE', 'A file is at most 4 MB')
      : new AdminApiError(
          400,
          'UNSUPPORTED_FILE',
          'Upload a JPEG, PNG or WebP image'
        );
  }

  const prefix = RESELLER_PREFIXES.problemSlips;
  const key = `${prefix}${caseId}/${sha16(bytes)}.${image.extension}`;

  // The row first: an object must never exist without a row the retention job can find.
  const moved = await prisma.resellerProblemCase.updateMany({
    where: {
      id: caseId,
      buyerUserId: userId,
      status: 'OPEN',
      // still the slip just read: a parallel upload would otherwise leave an object with no row
      slipKey: found.slipKey,
    },
    data: {
      slipKey: key,
      slipSha256: slipSha256(bytes),
      slipUploadedAt: now,
      slipPurgedAt: null,
    },
  });
  if (moved.count !== 1) {
    throw new AdminApiError(409, 'CASE_CHANGED', 'Please try again');
  }

  try {
    await putResellerObject({
      key,
      prefix,
      body: bytes,
      contentType: image.contentType,
    });
  } catch (error) {
    await prisma.resellerProblemCase.updateMany({
      where: { id: caseId, slipKey: key },
      data: {
        slipKey: found.slipKey,
        slipSha256: found.slipSha256,
        slipUploadedAt: found.slipUploadedAt,
      },
    });
    throw error;
  }

  if (found.slipKey && found.slipKey !== key) {
    // Best effort: the new image is in place, so a failure here only leaves the old one behind.
    await deleteResellerObject({ key: found.slipKey, prefix }).catch(() => {
      console.error('[reseller-cases] could not delete a replaced slip', {
        caseId,
      });
    });
  }
}
