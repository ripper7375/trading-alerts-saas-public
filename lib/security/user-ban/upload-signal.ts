/**
 * Records a hostile file sent by a signed-in account (rule UB-UPL-001, order UB-6b). Called where
 * an upload is read; the check and the publish run after the response. Recording only: what the
 * upload is answered is not touched, and nothing here throws.
 *
 * @module lib/security/user-ban/upload-signal
 */

import 'server-only';

import { after } from 'next/server';

import { emitSignal } from './emitter';
import { evidenceOf } from './evidence';
import { routeTemplateOf } from './payload-fields';
import { fetchSiteOf, requestIdOf, signalNetAndDevice } from './signal-request';
import { checkUploadContent } from './upload-check';

export interface UploadReport {
  userId: string;
  role: string | null | undefined;
  request: Request;
  file: { bytes: Uint8Array; name: string; type?: string };
}

/** The value of one cookie of a `cookie` header. */
function cookieOf(requestHeaders: Headers, name: string): string | undefined {
  for (const part of (requestHeaders.get('cookie') ?? '').split(';')) {
    const equals = part.indexOf('=');
    if (equals < 0 || part.slice(0, equals).trim() !== name) continue;
    const value = part.slice(equals + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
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

export function reportUpload(report: UploadReport): void {
  // An administrator is never scored, and a "view as" session is an administrator's.
  if (report.role === 'ADMIN') return;
  const failed = (error: unknown): void => {
    console.warn(
      '[security] a signal was not made:',
      error instanceof Error ? error.name : 'unknown'
    );
  };
  try {
    after(() => publish(report).catch(failed));
  } catch (error) {
    failed(error);
  }
}
