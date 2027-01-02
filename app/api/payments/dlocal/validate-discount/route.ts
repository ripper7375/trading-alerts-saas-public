/**
 * POST /api/payments/dlocal/validate-discount
 *
 * Validates a discount code for dLocal payments.
 *
 * Request Body:
 * - code: string (required) - The discount code to validate
 * - planType: 'THREE_DAY' | 'MONTHLY' | 'YEARLY' (required) - The plan type
 *
 * Response:
 * - 200: { valid: boolean, discountPercent?: number, message?: string }
 * - 400: Invalid request
 * - 401: Unauthorized
 *
 * @module app/api/payments/dlocal/validate-discount/route
 */

import {
  PRICE_UNAVAILABLE_BODY,
  PriceUnavailableError,
} from '@/lib/billing/price-unavailable';
import { getDiscountPercent } from '@/lib/affiliate/db';
import { effectiveRate } from '@/lib/affiliate/effective-rate';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth/auth-options';
import { prisma } from '@/lib/db/prisma';
import { logger } from '@/lib/logger';
import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';
import { reportCodeGuess } from '@/lib/security/user-ban/guess-signal';
import { reportRateRefusal } from '@/lib/security/user-ban/rate-refusal';

/** 10 validation attempts per minute per user (anti code-enumeration) */
const DISCOUNT_VALIDATE_RATE_LIMIT: RateLimitConfig = {
  limit: 10,
  windowSeconds: 60,
  prefix: 'ratelimit:discount-validate',
};

export const dynamic = 'force-dynamic';

interface ValidateDiscountRequest {
  code: string;
  planType: 'THREE_DAY' | 'MONTHLY' | 'YEARLY';
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // Check authentication
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    // Rate limit per user to prevent affiliate-code enumeration
    const rateLimit = await checkRateLimit(
      session.user.id,
      DISCOUNT_VALIDATE_RATE_LIMIT
    );
    if (!rateLimit.success) {
      await reportRateRefusal(session.user.id);
      return NextResponse.json(
        { valid: false, message: 'Too many attempts. Please try again later.' },
        { status: 429 }
      );
    }

    // Parse request body
    const body: ValidateDiscountRequest = await request.json();
    const { code, planType } = body;

    // Validate required fields
    if (!code || typeof code !== 'string') {
      return NextResponse.json(
        { valid: false, message: 'Discount code is required' },
        { status: 400 }
      );
    }

    if (!planType || !['THREE_DAY', 'MONTHLY', 'YEARLY'].includes(planType)) {
      return NextResponse.json(
        { valid: false, message: 'Invalid plan type' },
        { status: 400 }
      );
    }

    // 3-day plan doesn't support discount codes
    if (planType === 'THREE_DAY') {
      return NextResponse.json({
        valid: false,
        message: 'Discount codes are not available for the 3-day plan',
      });
    }

    const normalizedCode = code.toUpperCase().trim();
    // Detection only: it never changes what is answered.
    const guessed = (): void =>
      reportCodeGuess({ user: session.user, request, status: 200 });

    logger.info('Validating discount code', {
      code: normalizedCode,
      planType,
      userId: session.user.id,
    });

    // Look up the affiliate code in the database
    const affiliateCode = await prisma.affiliateCode.findFirst({
      where: {
        code: normalizedCode,
        status: 'ACTIVE',
      },
      include: {
        affiliateProfile: {
          select: {
            id: true,
            status: true,
          },
        },
      },
    });

    if (!affiliateCode) {
      logger.info('Discount code not found or inactive', {
        code: normalizedCode,
      });
      guessed();
      return NextResponse.json({
        valid: false,
        message: 'Invalid or expired discount code',
      });
    }

    // Check if affiliate is active
    if (affiliateCode.affiliateProfile?.status !== 'ACTIVE') {
      logger.info('Affiliate not active', {
        code: normalizedCode,
        affiliateId: affiliateCode.affiliateProfileId,
      });
      guessed();
      return NextResponse.json({
        valid: false,
        message: 'This discount code is no longer valid',
      });
    }

    // The code's own discount, up to the current SystemConfig discount (the
    // same ceiling checkout applies), so the screen never promises more than
    // the charge gives.
    const discountPercent = effectiveRate(
      affiliateCode.discountPercent,
      await getDiscountPercent()
    );

    logger.info('Discount code validated successfully', {
      code: normalizedCode,
      discountPercent,
      userId: session.user.id,
    });

    return NextResponse.json({
      valid: true,
      discountPercent,
      message: `${discountPercent}% discount will be applied`,
    });
  } catch (error) {
    if (error instanceof PriceUnavailableError) {
      return NextResponse.json(PRICE_UNAVAILABLE_BODY, { status: 503 });
    }
    logger.error('Failed to validate discount code', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    return NextResponse.json(
      { valid: false, message: 'Failed to validate discount code' },
      { status: 500 }
    );
  }
}
