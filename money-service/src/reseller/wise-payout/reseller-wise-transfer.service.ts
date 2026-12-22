/**
 * One Wise transfer of a reseller payout item, inside a Wise batch group. Twin of
 * `WiseTransferService` (Affiliate), writing `ResellerWiseTransfer`.
 *
 * Crash resumability: the row, with `customerTransactionId` (Wise's idempotency key), is written
 * BEFORE the Wise call, with `wiseTransferId` equal to it as a placeholder. A retry reuses the key.
 * Unlike the Affiliate path (review R20), a retry writes the FRESH quote and rate to the row before
 * calling Wise, so the row never shows a quote that was not the one sent.
 */

import { randomUUID } from 'crypto';

import { Injectable } from '@nestjs/common';
import type { ResellerWiseTransfer } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { WiseApiClient, WiseApiError } from '../../wise/wise-api.client';
import { WiseConfig } from '../../wise/wise.config';
import type { WiseQuoteResult } from '../../wise/services/wise-quote.service';

import { WISE_TRANSFER_REJECTED_STATE } from './reseller-wise.constants';

export interface CreateResellerTransferInput {
  payoutItemId: string;
  resellerWiseRecipientId: string;
  wiseBatchGroupId: string; // Wise batch-group UUID
  targetAccountId: string; // Wise recipient id
  reference: string;
  quote: WiseQuoteResult;
}

/** True while no Wise transfer id has come back for the row. */
export function isPlaceholderTransfer(transfer: {
  wiseTransferId: string;
  customerTransactionId: string;
}): boolean {
  return transfer.wiseTransferId === transfer.customerTransactionId;
}

/** A 4xx (other than a timeout or a throttle) means Wise created nothing. */
function isDefinitiveRefusal(error: unknown): boolean {
  if (!(error instanceof WiseApiError)) return false;
  const status = error.status ?? 0;
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

@Injectable()
export class ResellerWiseTransferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wiseApiClient: WiseApiClient,
    private readonly wiseConfig: WiseConfig
  ) {}

  async createBatchGroupTransfer(
    input: CreateResellerTransferInput
  ): Promise<{ transfer: ResellerWiseTransfer; created: boolean }> {
    const existing = await this.prisma.resellerWiseTransfer.findUnique({
      where: { payoutItemId: input.payoutItemId },
    });
    if (existing && !isPlaceholderTransfer(existing)) {
      return { transfer: existing, created: false };
    }

    const customerTransactionId =
      existing?.customerTransactionId ?? randomUUID();
    const quoted = {
      wiseQuoteId: input.quote.quoteId,
      sourceCurrency: input.quote.sourceCurrency,
      sourceValue: input.quote.sourceValue,
      targetCurrency: input.quote.targetCurrency,
      targetValue: input.quote.targetValue,
      rate: input.quote.rate,
      feeAmount: input.quote.feeAmount,
      feeBearer: input.quote.feeBearer,
      resellerWiseRecipientId: input.resellerWiseRecipientId,
    };

    const placeholder = existing
      ? await this.prisma.resellerWiseTransfer.update({
          where: { id: existing.id },
          data: { ...quoted, currentState: 'created' },
        })
      : await this.prisma.resellerWiseTransfer.create({
          data: {
            ...quoted,
            payoutItemId: input.payoutItemId,
            wiseTransferId: customerTransactionId, // placeholder
            customerTransactionId,
            reference: input.reference,
          },
        });

    let response: { id: number };
    try {
      response = await this.wiseApiClient.request<{ id: number }>(
        `/v3/profiles/${this.wiseConfig.profileId}/batch-groups/${input.wiseBatchGroupId}/transfers`,
        {
          method: 'POST',
          body: {
            targetAccount: Number(input.targetAccountId),
            quoteUuid: input.quote.quoteId,
            customerTransactionId,
            details: { reference: input.reference },
          },
        }
      );
    } catch (error) {
      // only a definitive refusal frees the item; a timeout may have created the transfer
      if (isDefinitiveRefusal(error)) {
        await this.prisma.resellerWiseTransfer.update({
          where: { id: placeholder.id },
          data: { currentState: WISE_TRANSFER_REJECTED_STATE },
        });
      }
      throw error;
    }

    const transfer = await this.prisma.resellerWiseTransfer.update({
      where: { id: placeholder.id },
      data: { wiseTransferId: String(response.id) },
    });
    return { transfer, created: true };
  }
}
