/**
 * The Stripe API version the code reads, and how a webhook event is brought to
 * it. A webhook endpoint has its own version and sends events in that shape; a
 * newer one moves fields the handlers use (`current_period_end` to the
 * subscription's items, an invoice line's `price` to `pricing`). Such an event
 * keeps its id and type, and its object is read again through the API, which
 * answers in our version.
 *
 * The same file in `lib/stripe/` and `money-service/src/stripe/`.
 */

import type Stripe from 'stripe';

export const STRIPE_API_VERSION = '2024-11-20.acacia';

/**
 * Throws when the object cannot be read: the caller answers 5xx so that Stripe
 * delivers the event again, rather than handle a shape the code cannot read.
 */
export async function atPinnedVersion(
  event: Stripe.Event,
  stripe: () => Stripe
): Promise<Stripe.Event> {
  if (!event.api_version || event.api_version === STRIPE_API_VERSION) {
    return event;
  }
  const id = (event.data.object as { id?: string }).id;
  if (!id) return event;

  let object: unknown;
  if (event.type.startsWith('customer.subscription.')) {
    object = await stripe().subscriptions.retrieve(id);
  } else if (event.type.startsWith('invoice.')) {
    object = await stripe().invoices.retrieve(id);
  } else if (event.type === 'charge.refunded') {
    object = await stripe().charges.retrieve(id);
  } else {
    return event;
  }
  return { ...event, data: { ...event.data, object } } as Stripe.Event;
}
