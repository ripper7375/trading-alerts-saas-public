/**
 * Puts `IdentityCapture` on a page only while `user_ban.identity_capture` is on, so that with the
 * setting off the browser runs and calls nothing. A Server Component.
 */

import { connection } from 'next/server';

import { isIdentityCaptureOn } from '@/lib/identity/setting';

import { IdentityCapture } from './identity-capture';

export async function IdentityCaptureGate(): Promise<React.JSX.Element | null> {
  // Read at each request: the setting changes without a deploy.
  await connection();
  return (await isIdentityCaptureOn()) ? <IdentityCapture /> : null;
}
