import { z } from 'zod';

import {
  BAN_ACCOUNT_TYPES,
  BAN_TABS,
  type BanListQuery,
  type BanSearchQuery,
} from './types';

/** The query of the list: the GET route refuses a bad one, the page falls back to the default. */
export const banListQuerySchema = z.object({
  tab: z.enum(BAN_TABS).default('review'),
  q: z.string().trim().max(100).optional(),
  type: z.enum(BAN_ACCOUNT_TYPES).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

/** The query of the blocked sign-ups and of the block list. */
export const banSearchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export function toBanSearchQuery(
  parsed: z.infer<typeof banSearchSchema>
): BanSearchQuery {
  const { q, page } = parsed;
  return { page, ...(q ? { q } : {}) };
}

export function toBanListQuery(
  parsed: z.infer<typeof banListQuerySchema>
): BanListQuery {
  const { tab, q, type, page } = parsed;
  return { tab, page, ...(q ? { q } : {}), ...(type ? { type } : {}) };
}
