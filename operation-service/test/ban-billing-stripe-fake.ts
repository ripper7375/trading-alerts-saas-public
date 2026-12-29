/**
 * An in-memory stand-in for the three Stripe subscription methods the ban system may use. It applies
 * updates, so a test reads what Stripe would hold afterwards, and records every call.
 */

export interface FakeSubscription {
  id: string;
  status: string;
  cancel_at_period_end: boolean;
  cancel_at: number | null;
  pause_collection: { behavior: string } | null;
  schedule: string | null;
  metadata: Record<string, string>;
  current_period_end: number;
}

export interface FakeStripeCall {
  method: 'retrieve' | 'update' | 'cancel';
  id: string;
  params?: Record<string, unknown>;
}

export function createFakeStripe(initial: Partial<FakeSubscription>[] = []) {
  const subscriptions = new Map<string, FakeSubscription>();
  for (const given of initial) {
    const subscription: FakeSubscription = {
      id: 'sub_1',
      status: 'active',
      cancel_at_period_end: false,
      cancel_at: null,
      pause_collection: null,
      schedule: null,
      metadata: {},
      current_period_end: Math.floor(Date.now() / 1000) + 20 * 86_400,
      ...given,
    };
    subscriptions.set(subscription.id, subscription);
  }
  const calls: FakeStripeCall[] = [];
  const failures = new Set<FakeStripeCall['method']>();

  function step(call: FakeStripeCall): FakeSubscription {
    calls.push(call);
    if (failures.delete(call.method)) throw new Error('stripe unreachable');
    const found = subscriptions.get(call.id);
    if (!found) {
      throw Object.assign(new Error('No such subscription'), {
        code: 'resource_missing',
      });
    }
    return found;
  }

  const copy = (value: FakeSubscription): FakeSubscription =>
    JSON.parse(JSON.stringify(value)) as FakeSubscription;

  const client = {
    subscriptions: {
      retrieve: async (id: string) => copy(step({ method: 'retrieve', id })),
      update: async (id: string, params: Record<string, unknown>) => {
        const found = step({ method: 'update', id, params });
        if ('pause_collection' in params) {
          const pause = params['pause_collection'];
          found.pause_collection =
            pause === '' ? null : (pause as { behavior: string });
        }
        if ('cancel_at_period_end' in params) {
          found.cancel_at_period_end = params[
            'cancel_at_period_end'
          ] as boolean;
        }
        const metadata = params['metadata'] as
          | Record<string, string>
          | undefined;
        for (const [key, value] of Object.entries(metadata ?? {})) {
          if (value === '') delete found.metadata[key];
          else found.metadata[key] = value;
        }
        return copy(found);
      },
      cancel: async (id: string, params?: Record<string, unknown>) => {
        const found = step({ method: 'cancel', id, params });
        found.status = 'canceled';
        return copy(found);
      },
    },
  };

  return {
    client,
    calls,
    get: (id = 'sub_1') => subscriptions.get(id) as FakeSubscription,
    writes: () => calls.filter((call) => call.method !== 'retrieve'),
    failNext: (method: FakeStripeCall['method']) => failures.add(method),
  };
}
