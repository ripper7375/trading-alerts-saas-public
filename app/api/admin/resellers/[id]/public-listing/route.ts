/**
 * GET /api/admin/resellers/[id]/public-listing   the listing, the application's consent hint and
 *                                                the exact card a buyer sees now
 * PUT /api/admin/resellers/[id]/public-listing   publish / unpublish / edit the public brand name
 *                                                and public business chat handle
 *
 * Admin only (`requireAdmin()` first, before any database access: fail closed). Monolith-only: the
 * `ResellerPublicListing` table is not mirrored in money-service. A publish needs the reseller's
 * consent confirmed (never automatic) and writes a `PUBLIC_LISTING_UPDATED` audit row. The PUT is
 * covered by the central CSRF check in `proxy.ts` like every other non-GET `/api/admin/**` call.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import {
  getPublicListingAdminView,
  publicListingInputSchema,
  updatePublicListing,
} from '@/lib/reseller/public-listing-ops';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await params;
    return adminJson(await getPublicListingAdminView(id));
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/[id]/public-listing'
    );
  }
}

export async function PUT(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const input = await parseJsonBody(request, publicListingInputSchema);
    return adminJson(
      await updatePublicListing(id, input, session.user.id, clientIp(request))
    );
  } catch (error) {
    return handleAdminError(
      error,
      'PUT /api/admin/resellers/[id]/public-listing'
    );
  }
}
