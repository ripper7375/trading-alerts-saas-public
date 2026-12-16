/**
 * GET   /api/admin/resellers/[id]/videos  the reseller's video submissions and Day-30 bonus claims
 * POST  /api/admin/resellers/[id]/videos  submit a draft video (https draft link) for pre-publish review
 * PATCH /api/admin/resellers/[id]/videos  one of: review (7 checks), publish, set_ad_codes, strike
 *
 * Every answer is `no-store`. The ad codes go in as plaintext over this one request and are stored
 * AES-256-GCM encrypted; no response ever carries a code (only `hasSparkAdsCode`, expiry dates).
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  AdminApiError,
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import {
  patchVideoSchema,
  submitVideoSchema,
} from '@/lib/reseller/admin-schemas';
import { listBonusClaims } from '@/lib/reseller/bonus-ops';
import { loadResellerProfile } from '@/lib/reseller/profile-ops';
import {
  listResellerVideos,
  patchVideo,
  submitVideo,
} from '@/lib/reseller/video-ops';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await params;
    const profile = await loadResellerProfile(id);
    if (!profile) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
    }
    const [videos, bonusClaims] = await Promise.all([
      listResellerVideos(id),
      listBonusClaims(id),
    ]);
    return adminJson({
      videos,
      bonusClaims,
      taxDocStatus: profile.taxDocStatus,
      complianceStrikes: profile.complianceStrikes,
    });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/[id]/videos');
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const input = await parseJsonBody(request, submitVideoSchema);
    const video = await submitVideo(
      id,
      input,
      session.user.id,
      clientIp(request)
    );
    return adminJson({ video }, 201);
  } catch (error) {
    return handleAdminError(error, 'POST /api/admin/resellers/[id]/videos');
  }
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const input = await parseJsonBody(request, patchVideoSchema);
    const video = await patchVideo(
      id,
      input,
      session.user.id,
      clientIp(request)
    );
    return adminJson({ video });
  } catch (error) {
    return handleAdminError(error, 'PATCH /api/admin/resellers/[id]/videos');
  }
}
