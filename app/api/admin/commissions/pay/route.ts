/**
 * Admin Pay Commission API Route
 *
 * POST: Mark commissions as paid for an affiliate
 *
 * @module app/api/admin/commissions/pay/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '.prisma/non-market-client';

import { requireAdmin } from '@/lib/auth/session';
import { AuthError } from '@/lib/auth/errors';
import { prisma } from '@/lib/db/prisma';
import {
  AFFILIATE_ON_HOLD_CODE,
  AFFILIATE_ON_HOLD_REASON,
  isAffiliatePayable,
} from '@/lib/disbursement/affiliate-hold';
import { getDisbursementSettings } from '@/lib/disbursement/settings';
import { boundedArray } from '@/lib/validations/bounded';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// VALIDATION SCHEMAS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// A payment names the commissions it settles: a few hundred at most. The ceiling only keeps a hostile
// body from costing memory (zod 3 parses every element before it applies `.max()`).
const MAX_COMMISSION_IDS = 5000;

const paySchema = z.object({
  affiliateId: z.string().min(1, 'Affiliate ID is required'),
  paymentMethod: z.string().min(1, 'Payment method is required'),
  paymentReference: z.string().min(1, 'Payment reference is required'),
  commissionIds: boundedArray(z.string(), MAX_COMMISSION_IDS).optional(),
});

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// POST - Pay Commissions
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * POST /api/admin/commissions/pay
 *
 * Mark commissions as paid for an affiliate.
 * If commissionIds not provided, pays all pending commissions.
 *
 * Request body:
 * - affiliateId: Affiliate profile ID
 * - paymentMethod: Method used for payment
 * - paymentReference: Transaction reference
 * - commissionIds: Optional array of specific commission IDs to pay
 *
 * @returns 200 - Payment recorded successfully
 * @returns 400 - Invalid request or no commissions to pay
 * @returns 401 - Unauthorized
 * @returns 403 - Forbidden (not admin)
 * @returns 404 - Affiliate not found
 * @returns 409 - The affiliate profile is not ACTIVE; the payout is on hold
 * @returns 500 - Server error
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // Require admin access
    const session = await requireAdmin();

    // Parse and validate request body
    const body = await request.json();
    const validation = paySchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: validation.error.flatten() },
        { status: 400 }
      );
    }

    const { affiliateId, paymentMethod, paymentReference, commissionIds } =
      validation.data;

    // Get affiliate
    const affiliate = await prisma.affiliateProfile.findUnique({
      where: { id: affiliateId },
    });

    if (!affiliate) {
      return NextResponse.json(
        { error: 'Affiliate not found' },
        { status: 404 }
      );
    }

    // This route pays PENDING commissions, which the approval gate never sees
    if (!isAffiliatePayable(affiliate.status)) {
      return NextResponse.json(
        { error: AFFILIATE_ON_HOLD_REASON, code: AFFILIATE_ON_HOLD_CODE },
        { status: 409 }
      );
    }

    // Build where clause for commissions
    const where: Prisma.CommissionWhereInput = {
      affiliateProfileId: affiliateId,
      status: 'PENDING',
      ...(commissionIds && commissionIds.length > 0
        ? { id: { in: commissionIds } }
        : {}),
    };

    // Get commissions to pay
    const commissionsToPay = await prisma.commission.findMany({
      where,
    });

    if (commissionsToPay.length === 0) {
      return NextResponse.json(
        { error: 'No pending commissions to pay' },
        { status: 400 }
      );
    }

    // Calculate total amount
    const totalAmount = commissionsToPay.reduce(
      (sum, c) => sum + Number(c.commissionAmount),
      0
    );

    // Check minimum payout — the admin-editable setting (DECISION-LOG F83).
    // Not pause-gated: this only RECORDS a payment made outside the system
    // (same reasoning as Wise mark-funded, spec D4).
    const { minimumPayoutUsd } = await getDisbursementSettings(prisma);
    if (totalAmount < minimumPayoutUsd) {
      return NextResponse.json(
        {
          error: `Total amount ($${totalAmount.toFixed(2)}) is below minimum payout threshold ($${minimumPayoutUsd})`,
        },
        { status: 400 }
      );
    }

    // Generate batch ID
    const batchId = `PAY-${Date.now()}-${affiliateId.slice(-6)}`;
    const paidAt = new Date();

    // Update commissions in a transaction
    await prisma.$transaction(async (tx) => {
      // Mark commissions as paid
      await tx.commission.updateMany({
        where: { id: { in: commissionsToPay.map((c) => c.id) } },
        data: {
          status: 'PAID',
          paidAt,
          paymentMethod,
          paymentReference,
          paymentBatchId: batchId,
        },
      });

      // Update affiliate balances
      await tx.affiliateProfile.update({
        where: { id: affiliateId },
        data: {
          pendingCommissions: { decrement: totalAmount },
          paidCommissions: { increment: totalAmount },
        },
      });
    });

    return NextResponse.json({
      success: true,
      message: 'Commissions marked as paid',
      payment: {
        batchId,
        affiliateId,
        commissionCount: commissionsToPay.length,
        totalAmount: Math.round(totalAmount * 100) / 100,
        paymentMethod,
        paymentReference,
        paidAt,
        paidBy: session.user?.email,
      },
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }

    console.error('Admin pay commission error:', error);
    return NextResponse.json(
      { error: 'Failed to process payment' },
      { status: 500 }
    );
  }
}
