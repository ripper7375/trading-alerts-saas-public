/**
 * Records what a signed-in account uploads: a hostile file (rule UB-UPL-001, order UB-6b) and the
 * upload itself (rule UB-UPL-002, order UB-6c3). Called where an upload is read; the checks and
 * the publish run after the response. Recording only: what the upload is answered is not touched,
 * and nothing here throws.
 *
 * @module lib/security/user-ban/upload-signal
 */

import 'server-only';

import { after } from 'next/server';

import { validateOrigin } from '@/lib/csrf';

import { isNotAnAdministrator } from './account-role';
import { emitSignal } from './emitter';
import { evidenceOf } from './evidence';
import { routeTemplateOf } from './payload-fields';
import {
  cookieOf,
  fetchSiteOf,
  isPrefetch,
  requestIdOf,
  signalNetAndDevice,
} from './signal-request';
import { checkUploadContent } from './upload-check';

/** Who sent a file, and the request that carried it. */
export interface UploadAttempt {
  userId: string;
  role: string | null | undefined;
  request: Request;
}

export interface UploadReport extends UploadAttempt {
  file: { bytes: Uint8Array; name: string; type?: string };
}

async function publish(report: UploadReport): Promise<void> {
  const found = checkUploadContent(report.file);
  if (!found) return;

  const { headers, method, url } = report.request;
  const site = headers.get('sec-fetch-site');
  const fetchSite = fetchSiteOf(headers);
  const requestId = requestIdOf(headers);
  await emitSignal({
    ruleId: 'UB-UPL-001',
    actorId: report.userId,
    attributable: site === null || site === 'same-origin',
    ctx: {
      method,
      route: routeTemplateOf(new URL(url).pathname),
      ...(requestId && { requestId }),
      ...(fetchSite && { fetchSite }),
    },
    ...signalNetAndDevice(headers, (name) => cookieOf(headers, name)),
    evidence: evidenceOf({
      field: found.field,
      matchClass: found.matchClass,
      extract: found.extract,
      value: found.value,
    }),
  });
}

async function publishAttempt(attempt: UploadAttempt): Promise<void> {
  const { headers, method, url } = attempt.request;
  const site = headers.get('sec-fetch-site');
  if (
    isPrefetch(headers) ||
    (site !== null && site !== 'same-origin') ||
    !(await validateOrigin(attempt.request)) ||
    !(await isNotAnAdministrator(attempt.userId))
  ) {
    return;
  }

  const fetchSite = fetchSiteOf(headers);
  const requestId = requestIdOf(headers);
  await emitSignal({
    ruleId: 'UB-UPL-002',
    actorId: attempt.userId,
    attributable: true,
    ctx: {
      method,
      route: routeTemplateOf(new URL(url).pathname),
      ...(requestId && { requestId }),
      ...(fetchSite && { fetchSite }),
    },
    ...signalNetAndDevice(headers, (name) => cookieOf(headers, name)),
  });
}

const failed = (error: unknown): void => {
  console.warn(
    '[security] a signal was not made:',
    error instanceof Error ? error.name : 'unknown'
  );
};

function afterResponse(
  { role }: UploadAttempt,
  work: () => Promise<void>
): void {
  // An administrator is never scored, and a "view as" session is an administrator's.
  if (role === 'ADMIN') return;
  try {
    after(() => work().catch(failed));
  } catch (error) {
    failed(error);
  }
}

export function reportUpload(report: UploadReport): void {
  afterResponse(report, () => publish(report));
}

/** One upload, of any content. */
export function reportUploadAttempt(attempt: UploadAttempt): void {
  afterResponse(attempt, () => publishAttempt(attempt));
}
