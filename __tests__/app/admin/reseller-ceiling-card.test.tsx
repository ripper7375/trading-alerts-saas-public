/**
 * Admin: the unpaid-code ceiling card shows what is unmet without enforcing it, and sends the
 * raise or its removal with a reason. `fetch` is stubbed.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { CeilingCard } from '@/app/admin/resellers/[id]/_tabs/ceiling-card';

const trusted = {
  noStrikes: true,
  neverSuspended: false,
  noUpheldReport: true,
  onTimePct: 80,
  onTimeOk: false,
  minOnTimePct: 90,
  capMax: 50,
  ratingCount: 0,
  ratingAverage: null,
  ratingOk: null as boolean | null,
  minRating: 4,
  minReviews: 10,
};

let fetchMock: jest.Mock;
const reload = jest.fn(async () => {});

const mount = (raised: number | null = null) =>
  render(
    <CeilingCard
      resellerId="res-1"
      contractCap={10}
      raised={raised}
      trusted={trusted}
      reload={reload}
    />
  );

beforeEach(() => {
  reload.mockClear();
  fetchMock = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

const body = () =>
  JSON.parse((fetchMock.mock.calls[0] as [string, { body: string }])[1].body);

it('shows the unmet checks and raises with a reason', async () => {
  mount();
  expect(screen.getByTestId('ceiling-checks')).toHaveTextContent(
    'Never suspended: not met'
  );
  expect(screen.getByTestId('ceiling-checks')).toHaveTextContent(
    'On time: 80% (needs 90%): not met'
  );
  expect(screen.queryByRole('button', { name: 'Remove raise' })).toBeNull();

  fireEvent.change(screen.getByLabelText('New ceiling (up to 50)'), {
    target: { value: '25' },
  });
  fireEvent.change(screen.getByLabelText('Why'), {
    target: { value: 'long good record' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save ceiling' }));

  await waitFor(() => expect(reload).toHaveBeenCalled());
  expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/admin/resellers/res-1');
  expect(body()).toEqual({
    action: 'set_raised_cap',
    cap: 25,
    reason: 'long good record',
  });
});

it('removes a raise', async () => {
  mount(25);
  expect(screen.getByText(/Raised to 25/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Why'), {
    target: { value: 'late twice' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Remove raise' }));
  await waitFor(() => expect(reload).toHaveBeenCalled());
  expect(body()).toEqual({
    action: 'set_raised_cap',
    cap: null,
    reason: 'late twice',
  });
});

it('shows the rating criteria only while reviews are on', () => {
  const card = (over: Partial<typeof trusted>) =>
    render(
      <CeilingCard
        resellerId="res-1"
        contractCap={10}
        raised={null}
        trusted={{ ...trusted, ...over }}
        reload={reload}
      />
    );
  const off = card({});
  expect(screen.getByTestId('ceiling-checks')).not.toHaveTextContent('Rating');
  off.unmount();
  card({ ratingOk: false, ratingAverage: 3.96, ratingCount: 25 });
  expect(screen.getByTestId('ceiling-checks')).toHaveTextContent(
    'Rating 3.96 from 25 reviews (needs 4 from 10): not met'
  );
});
