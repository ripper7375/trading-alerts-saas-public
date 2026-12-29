/**
 * The Stripe client of the ban system (order UB-3e): the same restricted key as the deletion
 * canceller, and only `subscriptions.retrieve`, `update` and `cancel`. No retry and a short
 * timeout, because an admin's request waits on it and the worker tries again anyway.
 */

import { Injectable } from '@nestjs/common';
import Stripe from 'stripe';

import { STRIPE_API_VERSION } from '../account-deletion/stripe-billing-canceller';

export class BillingKeyMissing extends Error {
  constructor() {
    super('STRIPE_RESTRICTED_KEY is not set, so billing cannot be changed');
  }
}

@Injectable()
export class BanBillingStripe {
  private instance: Stripe | null = null;

  client(): Stripe {
    if (this.instance) return this.instance;
    const key = process.env['STRIPE_RESTRICTED_KEY'];
    if (!key) throw new BillingKeyMissing();
    this.instance = new Stripe(key, {
      apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion,
      typescript: true,
      maxNetworkRetries: 0,
      timeout: 6_000,
    });
    return this.instance;
  }
}
