/**
 * Inferred input types of the inventory operations (kept apart so `inventory-ops.ts` does not
 * import zod schemas just for their types).
 */

import type { z } from 'zod';

import type { issueBatchSchema, revokeCodeSchema } from './admin-schemas';

export type IssueBatchInputType = z.infer<typeof issueBatchSchema>;
export type RevokeCodeInputType = z.infer<typeof revokeCodeSchema>;
