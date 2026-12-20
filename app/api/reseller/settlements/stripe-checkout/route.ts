/**
 * POST /api/reseller/settlements/stripe-checkout  (Milestone 5, decision D8 / H-18)
 *
 * The reseller pays for selected PENDING_PAYMENT codes by card. Off unless the SystemConfig switch
 * `reseller_stripe_checkout_enabled` is `true` (403 STRIPE_CHECKOUT_DISABLED, fail-closed;
 * money-service checks it again). `requireReseller()`, the central
 * CSRF origin check (`proxy.ts`, `/api/**`), a per-user budget, then zod-validate the body
 * (`codeIds` only) and FORWARD to money-service with the reseller's own session token. There is no
 * local fallback, and the success / cancel URLs are built by money-service from its own origin: a
 * client can never choose where Stripe sends the browser. The answer carries the Stripe Checkout
 * URL; nothing is marked paid here (only the verified Stripe webhook unlocks codes).
 */

import { NextRequest } from 'next/server';

import { isResellerStripeCheckoutEnabled } from '@/lib/reseller/config';
import { requireReseller } from '@/lib/reseller/guard';
import {
  AdminApiError,
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  forwardStripeCheckout,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import { portalCheckoutSchema } from '@/lib/reseller/portal-schemas';

export async function POST(request: NextRequest) {
  try {
    const { session } = await requireReseller();
    if (!(await isResellerStripeCheckoutEnabled())) {
      throw new AdminApiError(
        403,
        'STRIPE_CHECKOUT_DISABLED',
        'Card payment is not available right now'
      );
    }
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.checkout);
    const body = await parseJsonBody(request, portalCheckoutSchema);
    const checkout = await forwardStripeCheckout(request, body);
    return portalJson({
      checkoutUrl: checkout.checkoutUrl,
      settlementId: checkout.settlementId,
      reference: checkout.reference,
    });
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/settlements/stripe-checkout'
    );
  }
}
