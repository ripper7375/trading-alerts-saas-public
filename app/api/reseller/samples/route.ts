/**
 * GET /api/reseller/samples  (free sample codes M5)
 *
 * The signed-in reseller's own free sample codes and their counts. The reseller comes from the
 * session (`requireReseller()`), and nothing about who redeemed a code is returned except the date.
 */

import { requireReseller } from '@/lib/reseller/guard';
import { portalJson } from '@/lib/reseller/portal-api';
import { listResellerSamples } from '@/lib/sample-code/reporting';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';

export async function GET() {
  try {
    const { reseller } = await requireReseller();
    return portalJson(await listResellerSamples(reseller.id));
  } catch (error) {
    // removes codes from anything logged, and answers no-store like the portal handler
    return handleSampleCodeError(error, 'GET /api/reseller/samples');
  }
}
