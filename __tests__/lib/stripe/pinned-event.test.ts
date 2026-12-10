/**
 * @jest-environment node
 */

/**
 * A webhook endpoint has its own API version, and its events come in that
 * version's shape. The handlers are written for `STRIPE_API_VERSION`: under a
 * newer one `subscription.current_period_end` is gone, which wrote an invalid
 * date. An event in another version has its object read again through the API,
 * which answers in ours.
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

import type Stripe from 'stripe';

import { STRIPE_API_VERSION, atPinnedVersion } from '@/lib/stripe/pinned-event';

const NEWER = '2025-11-17.clover';

const subscriptions = { retrieve: jest.fn() };
const invoices = { retrieve: jest.fn() };
const charges = { retrieve: jest.fn() };
const client = jest.fn(
  () => ({ subscriptions, invoices, charges }) as unknown as Stripe
);

const event = (type: string, apiVersion: string | null): Stripe.Event =>
  ({
    id: 'evt_1',
    type,
    api_version: apiVersion,
    data: { object: { id: 'obj_1', shape: 'event' } },
  }) as unknown as Stripe.Event;

beforeEach(() => {
  jest.clearAllMocks();
  subscriptions.retrieve.mockResolvedValue({ id: 'obj_1', shape: 'ours' });
  invoices.retrieve.mockResolvedValue({ id: 'obj_1', shape: 'ours' });
  charges.retrieve.mockResolvedValue({ id: 'obj_1', shape: 'ours' });
});

describe('atPinnedVersion', () => {
  it.each([
    ['customer.subscription.updated', subscriptions],
    ['customer.subscription.deleted', subscriptions],
    ['invoice.payment_succeeded', invoices],
    ['invoice.payment_failed', invoices],
    ['charge.refunded', charges],
  ])('reads the object of a newer %s again', async (type, resource) => {
    const result = await atPinnedVersion(event(type, NEWER), client);

    expect(resource.retrieve).toHaveBeenCalledWith('obj_1');
    expect(result).toMatchObject({
      id: 'evt_1',
      type,
      data: { object: { shape: 'ours' } },
    });
  });

  it.each([STRIPE_API_VERSION, null])(
    'leaves an event of version %s alone, without a client',
    async (version) => {
      const original = event('customer.subscription.updated', version);
      await expect(atPinnedVersion(original, client)).resolves.toBe(original);
      expect(client).not.toHaveBeenCalled();
    }
  );

  it.each(['checkout.session.completed', 'charge.dispute.created'])(
    'leaves %s alone: what its handler reads has not moved',
    async (type) => {
      const original = event(type, NEWER);
      await expect(atPinnedVersion(original, client)).resolves.toBe(original);
    }
  );

  it('fails rather than hand a handler the wrong shape', async () => {
    subscriptions.retrieve.mockRejectedValue(new Error('Stripe is away'));
    await expect(
      atPinnedVersion(event('customer.subscription.updated', NEWER), client)
    ).rejects.toThrow('Stripe is away');
  });
});

describe('one version, one rule, both stacks', () => {
  const read = (path: string): string =>
    readFileSync(resolve(__dirname, '../../..', path), 'utf8');

  it('money-service has the same file', () => {
    expect(read('money-service/src/stripe/pinned-event.ts')).toBe(
      read('lib/stripe/pinned-event.ts')
    );
  });

  it.each([
    'lib/stripe/stripe.ts',
    'money-service/src/stripe/stripe.service.ts',
  ])('%s builds its client with that version', (path) => {
    expect(read(path)).toContain(
      'apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion'
    );
  });
});
