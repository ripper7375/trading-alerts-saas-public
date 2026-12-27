/**
 * Reseller profile operations behind `/api/admin/resellers` and `/api/admin/resellers/[id]`
 * (Milestone 3). The only module besides `serializers.ts` that names a ciphertext column, and it
 * only WRITES it (`encryptPaymentDetails`), never reads or returns it.
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

import { encryptPaymentDetails } from '@/lib/affiliate/payment-details-crypto';
import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import type { OnboardResellerInput, PatchResellerInput } from './admin-schemas';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { isValidPartnerHandle } from './code-generator';
import { getResellerSettings } from './config';
import {
  RESELLER_PROFILE_SELECT,
  serializeResellerProfile,
} from './serializers';
import {
  RESELLER_PREFIXES,
  checkPdf,
  putResellerObject,
  taxDocKey,
} from './storage';
import { buildUtmUrl } from './urls';
import { USDT_TRC20_METHOD } from './usdt';

export type ResellerProfileResult = ReturnType<typeof serializeResellerProfile>;

/** Loads one profile as a masked DTO, or null. */
export async function loadResellerProfile(
  id: string
): Promise<ResellerProfileResult | null> {
  const row = await prisma.resellerProfile.findUnique({
    where: { id },
    select: RESELLER_PROFILE_SELECT,
  });
  return row ? serializeResellerProfile(row) : null;
}

export async function onboardReseller(
  input: OnboardResellerInput,
  adminId: string,
  ipAddress: string | null
): Promise<ResellerProfileResult> {
  if (!isValidPartnerHandle(input.partnerHandle)) {
    throw new AdminApiError(
      400,
      'INVALID_HANDLE',
      'That partner handle is reserved or invalid'
    );
  }

  const user = await prisma.user.findUnique({
    where: { email: input.userEmail },
    select: { id: true, isActive: true, deletedAt: true },
  });
  if (!user || !user.isActive || user.deletedAt !== null) {
    throw new AdminApiError(
      404,
      'USER_NOT_FOUND',
      'No active account has that e-mail address'
    );
  }

  const data: Prisma.ResellerProfileUncheckedCreateInput = {
    userId: user.id,
    partnerHandle: input.partnerHandle,
    fullLegalName: input.fullLegalName,
    entityName: input.entityName ?? null,
    country: input.country,
    primaryChannelUrl: input.primaryChannelUrl,
    primaryPlatform: input.primaryPlatform,
    contactEmail: input.contactEmail,
    messagingChannel: input.messagingChannel,
    messagingHandle: input.messagingHandle,
    utmUrl: buildUtmUrl(input.partnerHandle),
    payoutMethod: input.payoutMethod,
    payoutDetailsEncrypted: encryptPaymentDetails({
      account: input.payoutAccount,
    }),
    payoutDetailsUpdatedAt: new Date(),
    payoutWalletTrc20:
      input.payoutMethod === USDT_TRC20_METHOD ? input.payoutAccount : null,
    taxIdEncrypted: input.taxId
      ? encryptPaymentDetails({ taxId: input.taxId })
      : null,
    notes: input.notes ?? null,
    createdBy: adminId,
  };

  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.resellerProfile.create({
      data,
      select: RESELLER_PROFILE_SELECT,
    });
    await writeResellerAudit(tx, {
      resellerId: row.id,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.RESELLER_ONBOARDED,
      entityType: 'ResellerProfile',
      entityId: row.id,
      metadata: {
        partnerHandle: row.partnerHandle,
        country: row.country,
        payoutMethod: row.payoutMethod,
        taxIdOnFile: input.taxId !== undefined,
      },
      ipAddress,
    });
    return row;
  });
  return serializeResellerProfile(created);
}

/**
 * Suspend / reactivate / tax status / notes / the inbound TRC-20 wallet. The state edges are
 * checked here. The View Bonus wallet is deliberately absent: see `payoutWalletUpdateSchema`.
 */
export async function patchReseller(
  id: string,
  input: PatchResellerInput,
  adminId: string,
  ipAddress: string | null
): Promise<ResellerProfileResult> {
  const row = await prisma.$transaction(async (tx) => {
    const current = await tx.resellerProfile.findUnique({
      where: { id },
      select: { id: true, userId: true, status: true },
    });
    if (!current) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
    }
    const now = new Date();
    let data: Prisma.ResellerProfileUpdateInput;
    let action: string;
    let metadata: Prisma.InputJsonValue = {};

    switch (input.action) {
      case 'suspend':
        if (current.status !== 'ACTIVE') {
          throw new AdminApiError(
            409,
            'INVALID_STATE',
            'Only an active reseller can be suspended'
          );
        }
        data = {
          status: 'SUSPENDED',
          suspendedAt: now,
          suspensionReason: input.reason,
          raisedUnpaidCap: null,
        };
        action = RESELLER_ADMIN_ACTION.RESELLER_SUSPENDED;
        metadata = { reason: input.reason };
        break;
      case 'reactivate':
        if (current.status !== 'SUSPENDED') {
          throw new AdminApiError(
            409,
            'INVALID_STATE',
            'Only a suspended reseller can be reactivated'
          );
        }
        // Reactivating releases held money, so the account behind the profile must be allowed first
        const owner = await tx.user.findUnique({
          where: { id: current.userId },
          select: { accountStatus: true },
        });
        if (owner?.accountStatus !== 'ACTIVE') {
          throw new AdminApiError(
            409,
            'ACCOUNT_NOT_ACTIVE',
            'The account is banned or closed. Unban it before reactivating.'
          );
        }
        data = { status: 'ACTIVE', suspendedAt: null, suspensionReason: null };
        action = RESELLER_ADMIN_ACTION.RESELLER_REACTIVATED;
        break;
      case 'set_tax_status':
        data = { taxDocStatus: input.taxDocStatus };
        action = RESELLER_ADMIN_ACTION.TAX_STATUS_SET;
        metadata = { taxDocStatus: input.taxDocStatus };
        break;
      case 'set_notes':
        data = { notes: input.notes === '' ? null : input.notes };
        action = 'NOTES_CHANGED';
        // notes are free text: the audit row records THAT they changed, never what they say
        metadata = { notesChanged: true };
        break;
      case 'set_raised_cap': {
        if (input.cap !== null) {
          if (current.status !== 'ACTIVE') {
            throw new AdminApiError(
              409,
              'INVALID_STATE',
              'Only an active reseller can have a raised ceiling'
            );
          }
          const { settings } = await getResellerSettings(tx);
          const max = settings.raisedUnpaidCapMax.value;
          if (max === null || input.cap > max) {
            throw new AdminApiError(
              400,
              'CAP_ABOVE_MAXIMUM',
              `The raised ceiling cannot exceed ${max ?? 0} codes`
            );
          }
        }
        data = { raisedUnpaidCap: input.cap };
        action = RESELLER_ADMIN_ACTION.RAISED_CAP_SET;
        metadata = { cap: input.cap, reason: input.reason };
        break;
      }
      case 'set_tron_wallets': {
        // Only the inbound wallet. The View Bonus wallet (`payoutWalletTrc20`) is changed by
        // money-service behind the Step-Up and is never written from this module.
        data = { registeredTronWallet: input.registeredTronWallet || null };
        action = RESELLER_ADMIN_ACTION.TRON_WALLETS_SET;
        // THAT it changed, never the address (audit rows carry no payout detail)
        metadata = { registeredChanged: true, payoutChanged: false };
        break;
      }
    }

    const updated = await tx.resellerProfile.update({
      where: { id },
      data,
      select: RESELLER_PROFILE_SELECT,
    });
    await writeResellerAudit(tx, {
      resellerId: id,
      actorId: adminId,
      action,
      entityType: 'ResellerProfile',
      entityId: id,
      metadata,
      ipAddress,
    });
    return updated;
  });
  return serializeResellerProfile(row);
}

/** Stores a W-8BEN PDF under `reseller-tax-docs/` and points the profile at it. */
export async function uploadTaxDocument(
  id: string,
  bytes: Uint8Array,
  adminId: string,
  ipAddress: string | null
): Promise<ResellerProfileResult> {
  const check = checkPdf(bytes);
  if (!check.ok) {
    throw new AdminApiError(
      check.reason === 'TOO_LARGE' ? 413 : 400,
      check.reason === 'TOO_LARGE' ? 'FILE_TOO_LARGE' : 'NOT_A_PDF',
      check.reason === 'TOO_LARGE'
        ? 'The PDF is larger than 4 MB'
        : 'The file is not a PDF'
    );
  }
  const exists = await prisma.resellerProfile.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!exists) throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');

  const key = taxDocKey(id, bytes);
  await putResellerObject({
    key,
    prefix: RESELLER_PREFIXES.taxDocs,
    body: bytes,
    contentType: check.contentType,
  });

  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.resellerProfile.update({
      where: { id },
      data: { taxDocKey: key },
      select: RESELLER_PROFILE_SELECT,
    });
    await writeResellerAudit(tx, {
      resellerId: id,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.TAX_DOCUMENT_UPLOADED,
      entityType: 'ResellerProfile',
      entityId: id,
      metadata: { bytes: bytes.length },
      ipAddress,
    });
    return updated;
  });
  return serializeResellerProfile(row);
}

/**
 * Retention (design 8, Milestone 4): clears `payoutDetailsEncrypted` 90 days after a reseller's
 * final close. A profile qualifies when it is TERMINATED, has no ACTIVE or SCHEDULED contract, no
 * settlement still open, no bonus claim still unpaid, its latest contract ended (terminated, else
 * its end date) at or before `cutoff` and its latest bonus payout was made at or before `cutoff`.
 * Write-only: the ciphertext is never read here. Returns the number of profiles cleared.
 */
export async function purgeTerminatedPayoutDetails(
  cutoff: Date
): Promise<number> {
  const cleared = await prisma.resellerProfile.updateMany({
    where: {
      status: 'TERMINATED',
      payoutDetailsEncrypted: { not: null },
      contracts: {
        none: {
          OR: [
            { status: { in: ['ACTIVE', 'SCHEDULED'] } },
            { terminatedAt: { gt: cutoff } },
            { terminatedAt: null, endDate: { gt: cutoff } },
          ],
        },
      },
      settlements: {
        none: { status: { in: ['PENDING_VERIFICATION', 'NEEDS_REVIEW'] } },
      },
      bonusClaims: {
        none: {
          OR: [
            { status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] } },
            { paidAt: { gt: cutoff } },
          ],
        },
      },
    },
    data: {
      payoutDetailsEncrypted: null,
      registeredTronWallet: null,
      payoutWalletTrc20: null,
    },
  });
  return cleared.count;
}
