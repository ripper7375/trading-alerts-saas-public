/**
 * The `evidence` of a signal about something a client sent (design v1.2 §8.10): the field it was
 * in, a short cleaned extract and a digest of the whole value. Never the whole value; and where
 * nothing of it may be kept, no digest either.
 *
 * @module lib/security/user-ban/evidence
 */

import 'server-only';

import { createHash } from 'node:crypto';

import {
  toUbExcerpt,
  type UbSignalEvidence,
} from '@trading-alerts/types/user-ban';

const MAX_FIELD_CHARS = 128;

export function evidenceOf(input: {
  field: string;
  matchClass: string;
  extract: string;
  value?: string | Uint8Array;
}): UbSignalEvidence {
  return {
    field: toUbExcerpt(input.field, MAX_FIELD_CHARS) || 'value',
    matchClass: input.matchClass,
    excerpt: toUbExcerpt(input.extract.replace(/[\t\n\r]+/g, ' ')),
    ...(input.value !== undefined && {
      valueSha256: createHash('sha256').update(input.value).digest('hex'),
    }),
  };
}
