/**
 * The redeem page tells the problem cases to reload when a redemption may have changed them.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ update: jest.fn() }),
}));
jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
    formatDate: (iso: string) => iso,
    formatDateTime: (iso: string) => iso,
  }),
}));
jest.mock('@/components/reseller/problem-case-card', () => ({
  ProblemCases: ({ refreshKey }: { refreshKey: number }) => (
    <div data-testid="case-refresh">{refreshKey}</div>
  ),
}));

import { RedeemView } from '@/components/reseller/redeem-view';

beforeEach(() => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      tier: 'PRO',
      expiresAt: '2027-02-01T00:00:00.000Z',
      durationDays: 30,
    }),
  })) as unknown as typeof fetch;
});

it('reloads the cases after a code is redeemed', async () => {
  render(<RedeemView signedIn />);
  expect(screen.getByTestId('case-refresh')).toHaveTextContent('0');
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'DTR-AB2CD3EF4G' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Activate PRO' }));
  await waitFor(() =>
    expect(screen.getByTestId('case-refresh')).toHaveTextContent('1')
  );
});
