/**
 * View Bonus v2 M4: the two new screens. The portal's Wise card shows only the last 4 digits and
 * the 72-hour hold, and saves through the reseller's own routes. The admin page offers only the
 * steps a batch's state allows, and says so when the feature is off.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import BonusPayoutsPage from '@/app/admin/resellers/bonus-payouts/page';
import { WisePayoutCard } from '@/components/reseller/dashboard/wise-payout-card';

jest.mock('@/lib/context/locale-context', () => {
  // one stable function, as the real provider gives: an effect may depend on it
  const value = {
    t: (_key: string, fallback?: string) => fallback ?? '',
    formatDateTime: (utc: string) => `at ${utc}`,
  };
  return { useLocale: () => value };
});

const answer = (status: number, body: unknown = null) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

describe('WisePayoutCard', () => {
  it('offers to add an account when there is none, and opens the reseller form', async () => {
    global.fetch = jest.fn().mockResolvedValue(answer(204)) as never;
    render(<WisePayoutCard />);

    expect(
      await screen.findByText('No bank account added yet.')
    ).toBeInTheDocument();
    expect(screen.getByText(/held for 72 hours/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add bank account' }));
    expect(screen.getByText('Payout currency')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith('/api/reseller/wise-recipient', {
      cache: 'no-store',
    });
  });

  it('shows the masked account and when a new destination may first be paid', async () => {
    global.fetch = jest.fn().mockResolvedValue(
      answer(200, {
        accountHolderName: 'Test Creator',
        targetCurrency: 'THB',
        accountTail: '7890',
        status: 'ACTIVE',
        payoutHoldUntil: '2027-01-08T00:00:00.000Z',
      })
    ) as never;
    render(<WisePayoutCard />);

    expect(
      await screen.findByText('Test Creator, THB, account ending 7890')
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'at 2027-01-08T00:00:00.000Z'
    );
  });
});

describe('/admin/resellers/bonus-payouts', () => {
  const summary = {
    id: 'batch-1',
    batchNumber: 'RSL-WISE-2026-12',
    periodKey: '2026-12',
    status: 'DRAFT',
    totalUsd: '18.00',
    itemCount: 1,
    createdAt: '2027-01-05T02:00:00.000Z',
  };

  it('lists held resellers and offers only prepare and cancel on a draft', async () => {
    global.fetch = jest.fn(async (path: string) => {
      if (path.endsWith('/preview')) {
        return answer(200, {
          periodKey: '2026-12',
          payouts: [],
          held: [
            {
              resellerId: 'res-2',
              partnerHandle: 'HELDONE',
              amountUsd: '20.00',
              claimCount: 1,
              reason: 'HELD_TAX_DOC',
            },
          ],
        });
      }
      if (path.endsWith('/batch-1')) {
        return answer(200, { ...summary, payInDetails: null, items: [] });
      }
      return answer(200, { items: [summary], total: 1 });
    }) as never;
    render(<BonusPayoutsPage />);

    expect(await screen.findByText('HELDONE')).toBeInTheDocument();
    expect(screen.getByText('Tax document not verified')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(
      await screen.findByRole('button', { name: 'Prepare transfers' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Cancel batch' })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Mark funded' })
    ).not.toBeInTheDocument();
  });

  it('reminds the admin that no withholding tax is deducted from a payout', () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(answer(404, { error: 'Not found' })) as never;
    render(<BonusPayoutsPage />);

    expect(screen.getByTestId('wht-notice')).toHaveTextContent(
      'Withholding tax (WHT) is not calculated or deducted yet'
    );
  });

  it('says the feature is switched off on a 404', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(answer(404, { error: 'Not found' })) as never;
    render(<BonusPayoutsPage />);

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'The monthly Wise payout is switched off.'
      )
    );
  });
});
