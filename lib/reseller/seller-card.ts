/**
 * Which directory card goes with a redeem warning or a waiting claim (claim on redeem, Stage 1).
 *
 * A genuine code's seller comes from the database (`sellerCardForCode`). For a code that does not
 * exist, only the handle typed inside it is known, and anyone can type a handle: the card is then
 * exactly what the public directory would show.
 *
 * @module lib/reseller/seller-card
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { canonicalizeTypedCode } from './code-generator';
import { isResellerReviewsEnabled } from './config';
import {
  DIRECTORY_PROFILE_SELECT,
  type DirectoryProfileRow,
  type SellerCard,
  buildSellerCard,
} from './directory';

const TYPED_HANDLE = /^DAVIN-([A-Z0-9]{2,12})-/;

/** The partner handle inside typed text that looks like a reseller code, or null. */
export function handleFromTypedCode(raw: string): string | null {
  return canonicalizeTypedCode(raw)?.match(TYPED_HANDLE)?.[1] ?? null;
}

/** While reviews are on, a verified and listed seller's card links to its reviews page. */
async function sellerCard(
  row: DirectoryProfileRow,
  now: Date,
  opts: { holdsGenuineCode: boolean }
): Promise<SellerCard | null> {
  const card = buildSellerCard(row, now, opts);
  if (
    card?.status === 'VERIFIED_ACTIVE' &&
    row.publicListing?.isPublished &&
    (await isResellerReviewsEnabled())
  ) {
    return { ...card, hasReviewsPage: true };
  }
  return card;
}

/** The seller of a genuine code, for the buyer who holds it. */
export async function sellerCardForCode(
  resellerId: string,
  now: Date = new Date()
): Promise<SellerCard | null> {
  const row = await prisma.resellerProfile.findUnique({
    where: { id: resellerId },
    select: DIRECTORY_PROFILE_SELECT,
  });
  return row ? sellerCard(row, now, { holdsGenuineCode: true }) : null;
}

/** The partner a typed, unknown code names, if there is one. */
export async function sellerCardForTypedCode(
  raw: string,
  now: Date = new Date()
): Promise<SellerCard | null> {
  const handle = handleFromTypedCode(raw);
  return handle === null ? null : sellerCardForTypedHandle(handle, now);
}

/** The same card for a handle already read from typed text: only what is public. */
export async function sellerCardForTypedHandle(
  handle: string,
  now: Date = new Date()
): Promise<SellerCard | null> {
  const row = await prisma.resellerProfile.findFirst({
    where: { partnerHandle: handle },
    select: DIRECTORY_PROFILE_SELECT,
  });
  return row ? sellerCard(row, now, { holdsGenuineCode: false }) : null;
}
