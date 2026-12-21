/**
 * @jest-environment node
 */
import React from 'react';
import { renderToString } from 'react-dom/server';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));

import { useProCountdown } from '@/components/usage/use-pro-countdown';
import type { ActiveProCountdownSnapshot } from '@/lib/billing/pro-countdown/types';

const ACTIVE: ActiveProCountdownSnapshot = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'ACTIVE',
  endsAt: '2027-04-08T18:00:00.000Z',
  expiringAt: '2027-04-05T18:00:00.000Z',
  accessEndsAt: '2027-04-08T18:50:00.000Z',
};

it('first render equals the server render, whatever the device clock says', () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-21T05:54:18.250Z')); // device 10 minutes ahead
  function Probe() {
    const v = useProCountdown(ACTIVE);
    return (
      <span data-now={v.nowMs} data-seconds={v.breakdown.seconds}>
        x
      </span>
    );
  }
  const html = renderToString(<Probe />);
  jest.useRealTimers();
  expect(html).toContain(`data-now="${Date.parse(ACTIVE.serverNow)}"`);
  expect(html).toContain('data-seconds="42"');
});
