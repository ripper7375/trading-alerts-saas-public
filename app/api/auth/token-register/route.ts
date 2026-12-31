import { NextRequest, NextResponse } from 'next/server';

import {
  createOperationApi,
  unwrapOperationApi,
} from '@/lib/api/generated/operation-api/client';
import { clientIp } from '@/lib/auth/auth-throttle';
import { csrfErrorResponse, validateOrigin } from '@/lib/csrf';
import { scheduleIdentityRecord } from '@/lib/identity/record';
import { signupBrowserHeaders } from '@/lib/identity/signup-guard';
import {
  forwardedRequestContext,
  OperationServiceError,
} from '@/lib/operation-service/client';
import {
  TURNSTILE_FAILED_CODE,
  verifyTurnstile,
} from '@/lib/security/turnstile';

interface RegisterSuccessBody {
  userId: string;
  message: string;
  autoVerified: boolean;
}

// Additive parallel path to app/api/auth/register/route.ts (bridge-first,
// F6) — calls operation-service's /auth/register. F27's blocking condition
// ("email logic ported") is now satisfied (Session 3-4/F29, re-confirmed at
// 4A-11/4B-19), and Session 4B-20 closed the one real gap that would have
// blocked this being a genuine behavior-preserving port: AuthService.register()
// didn't actually send the verification email until this session (Deviation 2).
// Mirrors token-login's own established shape exactly (CSRF/origin validation,
// forwardedRequestContext(), OperationServiceError handling) — no cookies are
// set here, matching SOURCE: registration never logs the user in immediately,
// it requires email verification first. Not wired into
// components/auth/register-form.tsx until NEXT_PUBLIC_AUTH_BRIDGE_ENABLED
// gates it (Session 4B-20's own rollout mechanism, DECISION-LOG.md F56).
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!(await validateOrigin())) {
    return csrfErrorResponse() as NextResponse;
  }

  let email: unknown;
  let password: unknown;
  let name: unknown;
  let turnstileToken: unknown;
  try {
    const body = await request.json();
    email = body?.email;
    password = body?.password;
    name = body?.name;
    turnstileToken = body?.turnstileToken;
  } catch {
    return NextResponse.json(
      { error: 'INVALID_REQUEST', message: 'Invalid JSON body' },
      { status: 400 }
    );
  }

  if (typeof email !== 'string' || typeof password !== 'string') {
    return NextResponse.json(
      { error: 'INVALID_REQUEST', message: 'email and password are required' },
      { status: 400 }
    );
  }

  if (name !== undefined && typeof name !== 'string') {
    return NextResponse.json(
      { error: 'INVALID_REQUEST', message: 'name must be a string' },
      { status: 400 }
    );
  }

  // CODE-15: with TURNSTILE_SECRET_KEY set, a registration needs a Cloudflare Turnstile token
  // that Cloudflare accepts. Checked before operation-service is called; the token is not
  // forwarded. Unset: skipped (local development).
  const humanCheck = await verifyTurnstile(
    turnstileToken,
    clientIp(request.headers)
  );
  if (!humanCheck.ok) {
    return NextResponse.json(
      { error: TURNSTILE_FAILED_CODE, message: 'Security check failed' },
      { status: 400 }
    );
  }

  try {
    const api = createOperationApi(null);
    const apiResult = await api.POST('/auth/register', {
      body: { email, password, name } as never,
      // UB-5b: what the sign-up guard reads about this browser.
      headers: {
        ...forwardedRequestContext(request),
        ...(await signupBrowserHeaders()),
      },
    });
    const result = await unwrapOperationApi<RegisterSuccessBody>(apiResult);
    // UB-5a: note the browser of this sign-up. Runs after the response and never throws.
    await scheduleIdentityRecord(result.userId, 'SIGNUP');

    return NextResponse.json({ success: true, ...result }, { status: 201 });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(
        {
          error: error.body.error,
          message: error.body.message,
          // UB-5b: the reference of a refused sign-up, for support.
          ...(error.body.reference && { reference: error.body.reference }),
        },
        { status: error.status }
      );
    }
    console.error('[token-register] operation-service call failed:', error);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: 'Something went wrong' },
      { status: 500 }
    );
  }
}
