/**
 * The admin page of the private offer: choose manual or automatic sending, and see that while the
 * schedule sends, the by-hand send to the cancelled-trial group is off.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import AdminPrivateOffersPage from '@/app/admin/private-offers/page';

const overview = (mode: 'MANUAL' | 'AUTO') => ({
  enabled: true,
  priceUsd: 20,
  mode,
  auto: {
    days: [2, 17],
    validDays: 7,
    minValidDays: 1,
    maxValidDays: 14,
    nextRun: '2026-12-17T05:00:00.000Z',
  },
  validDays: { default: 7, min: 1, max: 30 },
  maxRecipients: 500,
  batches: [
    {
      batchId: 'b1',
      sent: 4,
      redeemed: 1,
      active: 2,
      expired: 1,
      priceUsd: 20,
      createdAt: '2026-12-02T05:00:00.000Z',
      createdBy: 'auto',
    },
  ],
});

const mockFetch = jest.fn();

function respond(body: unknown, ok = true): Promise<Response> {
  return Promise.resolve({ ok, json: async () => body } as Response);
}

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch;
});

describe('AdminPrivateOffersPage: send mode', () => {
  it('says manual sending is on and the schedule sends nothing', async () => {
    mockFetch.mockImplementation(() => respond(overview('MANUAL')));
    render(<AdminPrivateOffersPage />);

    expect(await screen.findByTestId('mode-status')).toHaveTextContent(
      'Manual sending is on; the schedule sends nothing'
    );
    expect(screen.getByLabelText(/Manual\./)).toBeChecked();
  });

  it('says automatic sending is on and shows the next run and who sent the batch', async () => {
    mockFetch.mockImplementation(() => respond(overview('AUTO')));
    render(<AdminPrivateOffersPage />);

    expect(await screen.findByTestId('mode-status')).toHaveTextContent(
      'Automatic sending is on. Next run:'
    );
    expect(screen.getByLabelText(/Automatic\./)).toBeChecked();
    // the batch the schedule sent is labelled, not shown as a raw sender id
    expect(
      screen.getByText('Automatic', { selector: 'td' })
    ).toBeInTheDocument();
  });

  it('saves the chosen mode and the automatic validity', async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      respond(init?.method === 'PATCH' ? { success: true } : overview('MANUAL'))
    );
    render(<AdminPrivateOffersPage />);
    await screen.findByTestId('mode-status');

    fireEvent.click(screen.getByLabelText(/Automatic\./));
    fireEvent.change(
      screen.getByLabelText('Automatic offer valid for (days)'),
      {
        target: { value: '10' },
      }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save sending mode' }));

    await waitFor(() =>
      expect(mockFetch).toHaveBeenCalledWith('/api/admin/private-offers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'AUTO', autoValidDays: 10 }),
      })
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Automatic sending is on'
    );
  });

  it('while AUTO is on, a preview of the cancelled-trial group cannot be sent by hand', async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      respond(
        init?.method === 'POST'
          ? { count: 3, sample: ['a***@example.com'] }
          : overview('AUTO')
      )
    );
    render(<AdminPrivateOffersPage />);
    await screen.findByTestId('mode-status');

    fireEvent.click(screen.getByRole('button', { name: 'Preview recipients' }));

    const send = await screen.findByRole('button', {
      name: 'Send to 3 user(s)',
    });
    expect(send).toBeDisabled();
    expect(
      screen.getByText(/this group is sent to by the schedule/)
    ).toBeInTheDocument();
  });

  it('in MANUAL the same preview can be sent', async () => {
    mockFetch.mockImplementation((_url: string, init?: RequestInit) =>
      respond(
        init?.method === 'POST'
          ? { count: 3, sample: ['a***@example.com'] }
          : overview('MANUAL')
      )
    );
    render(<AdminPrivateOffersPage />);
    await screen.findByTestId('mode-status');

    fireEvent.click(screen.getByRole('button', { name: 'Preview recipients' }));

    expect(
      await screen.findByRole('button', { name: 'Send to 3 user(s)' })
    ).toBeEnabled();
  });
});
