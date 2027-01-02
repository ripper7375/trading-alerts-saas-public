/**
 * Attaches a customer's payment proof to their order (Milestone 4b, design rev 5.3, section 3.3
 * step 5). The web app has already read, checked and stored the file; this takes what it stated from
 * the signed ticket, and alone moves the order:
 *
 *  - `WAITING_PAYMENT` → `UNDER_REVIEW`: the float stays held, the confirmation deadline starts and
 *    the agent is told;
 *  - `EXPIRED`, up to 24 hours after its payment time → `DISPUTED` (a late proof): the float stays
 *    released and an administrator decides.
 *
 * Under the canonical locks (User, country queue, order), so the expiry job and a proof can never
 * both win. A bank reference or a file seen before is stored too, flagged for an administrator.
 *
 * Risk is `HIGH`, which blocks the agent's confirm until an administrator decides, for a duplicate,
 * a file saved by an image or PDF editor, and a payment stated as made before the order existed
 * (more than five minutes, as the web app measures it).
 *
 * @module remittance/remittance-proof.service
 */

import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { logger } from '../common/logger.util';
import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';

import { computeSlaDeadline } from './remittance-hours';
import { RemittanceOrderService } from './remittance-order.service';
import type { OwnerOrderView } from './remittance-order.view';
import {
  LATE_PROOF_WINDOW_MS,
  type ProofTicketClaims,
} from './remittance-proof-contract';
import {
  isUniqueViolation,
  lockCountryQueue,
  lockOrder,
  lockUser,
  runRemittanceTx,
} from './remittance-tx';

type Db = Prisma.TransactionClient;

const orderNotFound = () =>
  new NotFoundException({
    error: 'Order not found',
    code: 'REMITTANCE_ORDER_NOT_FOUND',
  });

const ticketRefused = () =>
  new ForbiddenException({
    error: 'This proof cannot be accepted',
    code: 'REMITTANCE_PROOF_TICKET_INVALID',
  });

const conflict = (code: string, error: string) =>
  new ConflictException({ error, message: error, code });

interface OrderKey {
  id: string;
  countryCode: string;
  reference: string;
}

@Injectable()
export class RemittanceProofService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly orders: RemittanceOrderService
  ) {}

  async attach(
    userId: string,
    reference: string,
    claims: ProofTicketClaims,
    now: Date = new Date()
  ): Promise<OwnerOrderView> {
    const order = await this.prisma.remittanceOrder.findFirst({
      where: { reference, userId },
      select: { id: true, countryCode: true, reference: true },
    });
    if (!order) throw orderNotFound();
    if (order.id !== claims.orderId) throw ticketRefused();

    const run = (duplicate: boolean) =>
      runRemittanceTx(this.prisma, (tx) =>
        this.attachInTx(tx, userId, order, claims, duplicate, now)
      );
    try {
      await run(false);
    } catch (error) {
      // Another order claimed the reference first. The refused insert ended the transaction, so it
      // starts again and stores this one as a suspected duplicate.
      if (!isUniqueViolation(error)) throw error;
      await run(true);
    }
    return this.orders.getForOwner(userId, reference, now);
  }

  private async attachInTx(
    tx: Db,
    userId: string,
    key: OrderKey,
    claims: ProofTicketClaims,
    refusedAsDuplicate: boolean,
    now: Date
  ): Promise<void> {
    await lockUser(tx, userId);
    await lockCountryQueue(tx, key.countryCode);
    if (!(await lockOrder(tx, key.id))) throw orderNotFound();

    const order = await tx.remittanceOrder.findUnique({
      where: { id: key.id },
      include: {
        assignedRailAccount: { select: { railCode: true } },
        assignedAgent: {
          select: {
            userId: true,
            timezone: true,
            operatingHoursJson: true,
            holidaysJson: true,
            acceptsOffHours: true,
          },
        },
        country: { select: { slaOperatingSeconds: true } },
      },
    });
    if (!order) throw orderNotFound();

    const intent = await tx.remittanceProofUploadIntent.findUnique({
      where: { id: claims.intentId },
    });
    if (
      !intent ||
      intent.orderId !== order.id ||
      intent.uploaderUserId !== userId ||
      intent.purpose !== claims.purpose
    ) {
      throw ticketRefused();
    }
    if (intent.consumedAt) {
      throw conflict(
        'REMITTANCE_PROOF_ALREADY_SUBMITTED',
        'This proof has already been submitted'
      );
    }

    const onTime =
      order.status === 'WAITING_PAYMENT' &&
      order.reserveState === 'HELD' &&
      claims.purpose === 'CUSTOMER_PROOF';
    // The expiry job won the race, or the customer is late: the same thing for the money.
    const late =
      order.status === 'EXPIRED' &&
      order.reserveState === 'RELEASED' &&
      now.getTime() - order.paymentExpiresAt.getTime() <= LATE_PROOF_WINDOW_MS;
    if (!onTime && !late) {
      throw conflict(
        'REMITTANCE_PROOF_NOT_ACCEPTED',
        'This order no longer accepts a payment proof'
      );
    }

    const consumed = await tx.remittanceProofUploadIntent.updateMany({
      where: { id: intent.id, consumedAt: null },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) {
      throw conflict(
        'REMITTANCE_PROOF_ALREADY_SUBMITTED',
        'This proof has already been submitted'
      );
    }

    const railCode = order.assignedRailAccount.railCode;
    const earlier = await tx.remittancePaymentProof.findFirst({
      where: {
        OR: [
          {
            countryCode: order.countryCode,
            railCode,
            referenceIdNormalized: claims.referenceIdNormalized,
          },
          { sha256Hash: claims.sha256Hash },
        ],
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    const duplicate = refusedAsDuplicate || earlier !== null;
    await tx.remittancePaymentProof.create({
      data: {
        orderId: order.id,
        uploaderUserId: userId,
        r2Key: claims.objectKey,
        mimeType: claims.mimeType,
        byteSize: claims.byteSize,
        sha256Hash: claims.sha256Hash,
        countryCode: order.countryCode,
        railCode,
        referenceIdRaw: claims.referenceIdRaw,
        referenceIdNormalized: claims.referenceIdNormalized,
        declaredPaidAt: new Date(claims.declaredPaidAt),
        consentAt: new Date(claims.consentAt),
        isLateProof: late,
        isDuplicateSuspect: duplicate,
        matchedDuplicateProofId: earlier?.id ?? null,
        forensicFlagsJson: claims.metadataFlags,
        riskTier:
          duplicate ||
          claims.metadataFlags.editorTag ||
          claims.metadataFlags.declaredBeforeOrder
            ? 'HIGH'
            : null,
      },
      select: { id: true },
    });

    if (late) {
      await tx.remittanceOrder.update({
        where: { id: order.id },
        data: { status: 'DISPUTED', proofUploadedAt: now },
      });
      logger.warn('[Remittance] late proof waits for an administrator', {
        reference: order.reference,
      });
      return;
    }

    const slaDeadlineAt = computeSlaDeadline(
      now,
      order.assignedAgent,
      order.country.slaOperatingSeconds
    );
    await tx.remittanceOrder.update({
      where: { id: order.id },
      data: { status: 'UNDER_REVIEW', proofUploadedAt: now, slaDeadlineAt },
    });
    await this.outbox.recordInTransaction(tx, {
      aggregateType: 'User',
      aggregateId: order.assignedAgent.userId,
      eventType: 'REMITTANCE_AGENT_NEW_PROOF',
      payload: {
        reference: order.reference,
        slaDeadlineAt: slaDeadlineAt.toISOString(),
      },
    });
  }
}
