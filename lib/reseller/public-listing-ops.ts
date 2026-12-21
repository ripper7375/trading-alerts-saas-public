/**
 * Admin control of the public Authorized Reseller Directory (Milestone 6d).
 *
 * `GET` / `PUT /api/admin/resellers/[id]/public-listing` (both `requireAdmin()` first) read and
 * change the one `ResellerPublicListing` row of a reseller. Rules, each also enforced by a CHECK in
 * migration 20261221020000:
 *  - NEVER auto-publish. A listing goes live only when an Admin confirms the reseller's explicit
 *    consent (`consentConfirmed`, or an earlier recorded `consentedAt`). The reseller's application
 *    answer (`publicDirectoryConsent`) is shown as a HINT to pre-fill the form, nothing more.
 *  - Only an ACTIVE reseller can be published; suspending or terminating one needs no action here
 *    (the directory then shows the warning status and hides every contact detail by itself).
 *  - Public data only: a brand name and one public business chat handle (never a private mobile
 *    number without the reseller's explicit consent as a public business contact).
 *  - Every change writes a `PUBLIC_LISTING_UPDATED` audit row (flags only, never the free text).
 *
 * @module lib/reseller/public-listing-ops
 */

import type { Prisma } from '.prisma/non-market-client';
import { z } from 'zod';

import { prisma } from '@/lib/db/prisma';
import { AdminApiError } from '@/lib/reseller/admin-api';
import { MESSAGING_CHANNELS } from '@/lib/reseller/application-constants';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';
import {
  DIRECTORY_PROFILE_SELECT,
  buildDirectoryItem,
  type DirectoryItem,
} from '@/lib/reseller/directory';

const emptyToNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/** A plain public handle: `@mychannel`, a LINE OA id, a Telegram name. No URL, no spaces. */
const publicHandle = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => !/\s/.test(value), 'No spaces in a handle')
  .refine(
    (value) => !/:\/\//.test(value) && !/^www\./i.test(value),
    'A handle, not a link'
  );

export const publicListingInputSchema = z
  .object({
    isPublished: z.boolean(),
    displayName: z.preprocess(
      emptyToNull,
      z.string().trim().min(1).max(100).nullable()
    ),
    publicContactChannel: z.preprocess(
      emptyToNull,
      z.enum(MESSAGING_CHANNELS).nullable()
    ),
    publicContactHandle: z.preprocess(emptyToNull, publicHandle.nullable()),
    /** The Admin confirms the reseller consented to appear in the public directory. */
    consentConfirmed: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.publicContactChannel === null) !==
      (value.publicContactHandle === null)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['publicContactHandle'],
        message: 'Give the chat app and the handle together, or neither',
      });
    }
  });

export type PublicListingInput = z.infer<typeof publicListingInputSchema>;

export interface PublicListingAdminView {
  reseller: { partnerHandle: string; status: string; country: string };
  listing: {
    isPublished: boolean;
    displayName: string | null;
    publicContactChannel: string | null;
    publicContactHandle: string | null;
    consentedAt: string | null;
    updatedAt: string;
  } | null;
  /** What the reseller said on the application form (a hint to pre-fill; never auto-published). */
  applicationHint: {
    publicDirectoryConsent: boolean;
    publicContactChannel: string | null;
    publicContactHandle: string | null;
  } | null;
  /** Exactly the card a buyer sees for this partner now (null: nothing is claimed). */
  preview: DirectoryItem | null;
  /** True when the partner appears in the browse list (verified AND published). */
  listedInBrowse: boolean;
  canPublish: boolean;
}

async function loadView(
  client: Prisma.TransactionClient | typeof prisma,
  resellerId: string
): Promise<PublicListingAdminView> {
  const profile = await client.resellerProfile.findUnique({
    where: { id: resellerId },
    select: { userId: true },
  });
  if (!profile) throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');

  const [directoryRow, listing, application] = await Promise.all([
    client.resellerProfile.findUnique({
      where: { id: resellerId },
      select: DIRECTORY_PROFILE_SELECT,
    }),
    client.resellerPublicListing.findUnique({ where: { resellerId } }),
    client.resellerApplication.findFirst({
      where: { userId: profile.userId, status: 'APPROVED' },
      orderBy: { createdAt: 'desc' },
      select: {
        publicDirectoryConsent: true,
        publicContactChannel: true,
        publicContactHandle: true,
      },
    }),
  ]);
  if (!directoryRow) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
  }

  const preview = buildDirectoryItem(directoryRow, new Date());
  return {
    reseller: {
      partnerHandle: directoryRow.partnerHandle,
      status: directoryRow.status,
      country: directoryRow.country,
    },
    listing: listing
      ? {
          isPublished: listing.isPublished,
          displayName: listing.displayName,
          publicContactChannel: listing.publicContactChannel,
          publicContactHandle: listing.publicContactHandle,
          consentedAt: listing.consentedAt?.toISOString() ?? null,
          updatedAt: listing.updatedAt.toISOString(),
        }
      : null,
    applicationHint: application,
    preview,
    listedInBrowse:
      preview !== null &&
      preview.status === 'VERIFIED_ACTIVE' &&
      listing?.isPublished === true,
    canPublish: directoryRow.status === 'ACTIVE',
  };
}

export async function getPublicListingAdminView(
  resellerId: string
): Promise<PublicListingAdminView> {
  return loadView(prisma, resellerId);
}

export async function updatePublicListing(
  resellerId: string,
  input: PublicListingInput,
  adminId: string,
  ipAddress: string | null
): Promise<PublicListingAdminView> {
  return prisma.$transaction(async (tx) => {
    const profile = await tx.resellerProfile.findUnique({
      where: { id: resellerId },
      select: { id: true, status: true },
    });
    if (!profile) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
    }
    const existing = await tx.resellerPublicListing.findUnique({
      where: { resellerId },
    });

    if (input.isPublished && profile.status !== 'ACTIVE') {
      throw new AdminApiError(
        409,
        'INVALID_STATE',
        'Only an active reseller can be published in the directory'
      );
    }

    const now = new Date();
    const consentedAt =
      existing?.consentedAt ?? (input.consentConfirmed === true ? now : null);
    if (input.isPublished && consentedAt === null) {
      throw new AdminApiError(
        409,
        'CONSENT_REQUIRED',
        'Confirm that the reseller consented to a public listing before publishing'
      );
    }

    const data = {
      isPublished: input.isPublished,
      displayName: input.displayName,
      publicContactChannel: input.publicContactChannel,
      publicContactHandle: input.publicContactHandle,
      consentedAt,
      updatedBy: adminId,
    };
    const row = await tx.resellerPublicListing.upsert({
      where: { resellerId },
      create: { resellerId, ...data },
      update: data,
    });

    await writeResellerAudit(tx, {
      resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.PUBLIC_LISTING_UPDATED,
      entityType: 'ResellerPublicListing',
      entityId: row.id,
      // Flags only: the display name and the handle are free text.
      metadata: {
        isPublished: input.isPublished,
        wasPublished: existing?.isPublished ?? false,
        consentRecorded: consentedAt !== null,
        consentNewlyConfirmed: !existing?.consentedAt && consentedAt !== null,
        hasDisplayName: input.displayName !== null,
        publicContactChannel: input.publicContactChannel,
      },
      ipAddress,
    });

    return loadView(tx, resellerId);
  });
}
