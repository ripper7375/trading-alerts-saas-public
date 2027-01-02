/**
 * GET /api/remittance/context?country=PH&src=fb&to=login|register
 *
 * The step before a signed-out visitor of `/pay/local` signs in or registers: keeps the country and
 * source in the `davin_remit_ctx` cookie and sends them on with a `callbackUrl` back to the page.
 * The address is built here from a checked country, never taken from the request.
 *
 * @module app/api/remittance/context/route
 */

import { NextRequest, NextResponse } from 'next/server';

import {
  countryCodeFrom,
  entrySourceFrom,
  REMITTANCE_CTX_COOKIE,
  REMITTANCE_CTX_MAX_AGE_SECONDS,
  serializeRemittanceContext,
} from '@/lib/remittance/context-cookie';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const country = countryCodeFrom(params.get('country'));
  const destination = params.get('to') === 'register' ? 'register' : 'login';
  const back = country ? `/pay/local?country=${country}` : '/pay/local';

  const target = new URL(`/${destination}`, request.url);
  target.searchParams.set('callbackUrl', back);
  const response = NextResponse.redirect(target, 303);
  response.headers.set('Cache-Control', 'no-store');
  response.cookies.set(
    REMITTANCE_CTX_COOKIE,
    serializeRemittanceContext({
      country,
      src: entrySourceFrom(params.get('src')),
    }),
    {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: REMITTANCE_CTX_MAX_AGE_SECONDS,
    }
  );
  return response;
}
