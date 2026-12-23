/**
 * The reseller's Wise payout destination. Twin of `WiseRecipientService` (Affiliate), writing
 * `ResellerWiseRecipient`: no bank detail reaches Postgres or a log, only the last 4 digits and a
 * SHA-256 fingerprint. A new or changed destination starts the 72-hour payout hold (review R7) and
 * the account owner is told, in the same transaction as the write.
 */

import { createHash } from 'crypto';

import { Injectable } from '@nestjs/common';
import type { ResellerWiseRecipient } from '@prisma/client';

import {
  PAYOUT_DETAILS_HOLD_HOURS,
  classifyRecipientChange,
  isOnPayoutHold,
  payoutHoldUntil,
} from '../../disbursement/payout-details-hold';
import { OutboxService } from '../../outbox/outbox.service';
import { PrismaService } from '../../prisma/prisma.service';
import { WiseApiClient } from '../../wise/wise-api.client';
import { ACCOUNTS_URL } from '../../wise/wise.constants';
import type {
  CreateRecipientDto,
  WiseRecipientResponse,
} from '../../wise/wise.types';

const ACCOUNT_TAIL_CANDIDATE_KEYS = [
  'accountNumber',
  'iban',
  'clabe',
  'cardNumber',
  'ifscCode',
];

export interface ResellerRecipientSummary {
  accountHolderName: string;
  targetCurrency: string;
  recipientCountry: string;
  legalType: string;
  accountTail: string | null;
  status: string;
  /** ISO instant while a change is still on hold, otherwise null. */
  payoutHoldUntil: string | null;
  updatedAt: string;
}

@Injectable()
export class ResellerWiseRecipientService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wiseApiClient: WiseApiClient,
    private readonly outbox: OutboxService
  ) {}

  async get(resellerId: string): Promise<ResellerRecipientSummary | null> {
    const recipient = await this.prisma.resellerWiseRecipient.findUnique({
      where: { resellerId },
    });
    return recipient ? this.toSummary(recipient) : null;
  }

  async createOrReplace(input: {
    resellerId: string;
    userId: string;
    payload: CreateRecipientDto;
    recipientCountry: string;
    legalType: string;
  }): Promise<ResellerRecipientSummary> {
    const { payload } = input;
    const detailsFingerprint = createHash('sha256')
      .update(JSON.stringify(this.canonicalize(payload.details)))
      .digest('hex');

    const response = await this.wiseApiClient.request<WiseRecipientResponse>(
      `${ACCOUNTS_URL}?refund=false`,
      { method: 'POST', body: payload, redactBodyFields: ['details'] }
    );

    const shared = {
      wiseRecipientId: String(response.id),
      wiseProfileId: String(payload.profile),
      accountHolderName: payload.accountHolderName,
      targetCurrency: payload.currency,
      recipientCountry: input.recipientCountry,
      legalType: input.legalType,
      requirementsType: payload.type,
      accountTail: this.accountTail(payload.details),
      detailsFingerprint,
      status: 'ACTIVE',
    };

    const recipient = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.resellerWiseRecipient.findUnique({
        where: { resellerId: input.resellerId },
      });
      const changeKind = classifyRecipientChange(existing, shared);
      const changedAt = new Date();
      const saved = await tx.resellerWiseRecipient.upsert({
        where: { resellerId: input.resellerId },
        create: {
          resellerId: input.resellerId,
          ...shared,
          detailsChangedAt: changedAt,
        },
        update: {
          ...shared,
          invalidReason: null,
          ...(changeKind ? { detailsChangedAt: changedAt } : {}),
        },
      });
      if (changeKind) {
        // aggregateId is the User who is told; nothing about the bank account is sent
        await this.outbox.recordInTransaction(tx, {
          aggregateType: 'ResellerWiseRecipient',
          aggregateId: input.userId,
          eventType: 'PAYOUT_DETAILS_CHANGED',
          payload: {
            // words the owner's notice; absent means an affiliate's account
            accountKind: 'RESELLER',
            resellerId: input.resellerId,
            changeKind,
            changedAt: changedAt.toISOString(),
            holdUntil: payoutHoldUntil(changedAt).toISOString(),
            holdHours: PAYOUT_DETAILS_HOLD_HOURS,
          },
        });
      }
      return saved;
    });

    return this.toSummary(recipient);
  }

  private toSummary(
    recipient: ResellerWiseRecipient
  ): ResellerRecipientSummary {
    const held = isOnPayoutHold(recipient.detailsChangedAt, new Date());
    return {
      accountHolderName: recipient.accountHolderName,
      targetCurrency: recipient.targetCurrency,
      recipientCountry: recipient.recipientCountry,
      legalType: recipient.legalType,
      accountTail: recipient.accountTail,
      status: recipient.status,
      payoutHoldUntil: held
        ? payoutHoldUntil(recipient.detailsChangedAt as Date).toISOString()
        : null,
      updatedAt: recipient.updatedAt.toISOString(),
    };
  }

  private accountTail(details: Record<string, unknown>): string | null {
    for (const key of ACCOUNT_TAIL_CANDIDATE_KEYS) {
      const value = details[key];
      if (typeof value === 'string' && value.length > 0) {
        return value.slice(-4);
      }
    }
    return null;
  }

  private canonicalize(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => this.canonicalize(item));
    }
    if (value && typeof value === 'object') {
      return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          acc[key] = this.canonicalize((value as Record<string, unknown>)[key]);
          return acc;
        }, {});
    }
    return value;
  }
}
