import { AsyncLocalStorage } from 'async_hooks';

import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { emailHintFromHeaders, type EmailLocaleHint } from './i18n';

/**
 * What one request carries for e-mail language matching.
 *
 * - `hint`: the reader's language and formats for the request in flight, as the
 *   Next.js app forwarded them (`x-email-language`, `x-email-formats`,
 *   `x-email-timezone`; see `forwardedRequestContext()` in the monolith).
 * - `authenticatedEmail`: the address `JwtAuthGuard` verified for this request,
 *   set only after the token, the account state and the device session passed.
 *   It is what tells "the account owner acting on their own account" (their
 *   current UI language is the right one) from "a third party triggered a mail
 *   to someone" (the owner's saved choice stays first).
 */
interface EmailLocaleRequestState {
  hint: EmailLocaleHint;
  authenticatedEmail?: string;
}

const requestState = new AsyncLocalStorage<EmailLocaleRequestState>();

/** The hint of the request being handled, or none outside a request. */
export function currentEmailLocaleHint(): EmailLocaleHint {
  return requestState.getStore()?.hint ?? {};
}

/** The address the guard verified for the request being handled, if any. */
export function currentAuthenticatedEmail(): string | undefined {
  return requestState.getStore()?.authenticatedEmail;
}

/**
 * Records `email` as the verified owner of the request being handled. Called
 * by `JwtAuthGuard` once the caller is authenticated; a no-op outside a request.
 */
export function setAuthenticatedEmailLocaleOwner(email: string): void {
  const state = requestState.getStore();
  if (state) state.authenticatedEmail = email;
}

@Injectable()
export class EmailLocaleContextMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    requestState.run(
      { hint: emailHintFromHeaders((name) => req.header(name)) },
      () => {
        next();
      }
    );
  }
}
