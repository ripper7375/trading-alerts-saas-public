/**
 * POST /api/admin/resellers/crypto-ledger/import
 *
 * Uploads one Binance TH `.xlsx` export (Milestone 6b), multipart: `file`, and optionally
 * `direction` (`DEPOSIT` | `WITHDRAWAL`; without it the file says which). Rows already in the
 * ledger are not inserted again, TXIDs are matched against reseller money, and the upload is
 * audited (`CRYPTO_LEDGER_IMPORTED`). Nothing is confirmed, unlocked or paid. Admin only,
 * `no-store`.
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import {
  AdminApiError,
  adminJson,
  clientIp,
  handleAdminError,
  isMultipart,
  parseMultipart,
} from '@/lib/reseller/admin-api';
import { LEDGER_DIRECTIONS } from '@/lib/reseller/crypto-ledger';
import { importCryptoLedger } from '@/lib/reseller/crypto-ledger-ops';

const directionSchema = z.enum(LEDGER_DIRECTIONS).optional();

export async function POST(request: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!isMultipart(request)) {
      throw new AdminApiError(400, 'INVALID_INPUT', 'Upload an .xlsx file');
    }
    const { fields, file } = await parseMultipart(request);
    if (!file) {
      throw new AdminApiError(400, 'FILE_REQUIRED', 'Choose an .xlsx file');
    }
    const result = await importCryptoLedger({
      bytes: file.bytes,
      direction: directionSchema.parse(fields['direction'] || undefined),
      adminId: session.user.id,
      ipAddress: clientIp(request),
    });
    return adminJson(result);
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/crypto-ledger/import'
    );
  }
}
