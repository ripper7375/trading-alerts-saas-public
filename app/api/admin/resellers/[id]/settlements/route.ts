/**
 * POST /api/admin/resellers/[id]/settlements  (step 1 of the two-step unlock, C-10)
 *
 * Records a wholesale remittance: an optional payment slip (JPEG / PNG / WebP, <= 4 MB, stored
 * under `reseller-slips/`) and / or an external transaction reference (Skrill, Wise, or the USDT
 * TXID with its sending wallet), stamps the contract's unit price, total and 10:00 ICT batch, and
 * binds the chosen PENDING_PAYMENT codes. It spends NO
 * Step-Up token and unlocks nothing: the Step-Up confirm is a separate call.
 *
 * Accepts JSON (no slip) or multipart (`file` + the same fields; `codeIds` as a JSON array or a
 * comma-separated list).
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  isMultipart,
  parseJsonBody,
  parseMultipart,
} from '@/lib/reseller/admin-api';
import { createSettlementSchema } from '@/lib/reseller/admin-schemas';
import { createSettlement } from '@/lib/reseller/settlement-ops';

interface RouteContext {
  params: Promise<{ id: string }>;
}

function codeIdsOf(raw: string | undefined): string[] {
  if (!raw) return [];
  const text = raw.trim();
  if (text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === 'string')
        : [];
    } catch {
      return [];
    }
  }
  return text
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const ip = clientIp(request);

    if (isMultipart(request)) {
      const form = await parseMultipart(request);
      const input = createSettlementSchema.parse({
        contractId: form.fields['contractId'],
        paymentMethod: form.fields['paymentMethod'],
        externalTransactionRef:
          form.fields['externalTransactionRef'] || undefined,
        sourceAddress: form.fields['sourceAddress'] || undefined,
        codeIds: codeIdsOf(form.fields['codeIds']),
        notes: form.fields['notes'] || undefined,
      });
      const settlement = await createSettlement(
        id,
        input,
        form.file?.bytes ?? null,
        session.user.id,
        ip
      );
      return adminJson({ settlement }, 201);
    }

    const input = await parseJsonBody(request, createSettlementSchema);
    const settlement = await createSettlement(
      id,
      input,
      null,
      session.user.id,
      ip
    );
    return adminJson({ settlement }, 201);
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/[id]/settlements'
    );
  }
}
