/**
 * The member rows of a free sample cluster finding (order T2b): what each account holds, and
 * ending or restoring one sample after a confirmation with a written reason.
 *
 * @module __tests__/components/admin/sample-cluster-members.test
 */

import { render as rtlRender, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { SampleClusterMembers } from '@/components/admin/SampleClusterMembers';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

function render(ui: React.ReactElement) {
  return rtlRender(ui, { wrapper: LocaleProvider });
}

jest.mock('next/navigation', () => ({
  usePathname: () => '/admin/fraud-alerts/fa-1',
}));

const member = (userId: string, over: Record<string, unknown> = {}) => ({
  userId,
  email: `${userId}@example.com`,
  redeemedAt: '2026-12-26T10:00:00.000Z',
  endsAt: '2027-01-02T10:00:00.000Z',
  state: 'RUNNING',
  first: false,
  canEnd: false,
  canRestore: false,
  blocker: null,
  endedAutomatically: false,
  suspendedAutomatically: false,
  ...over,
});

const cluster = {
  exemptReasons: [] as string[],
  members: [
    member('first', { first: true, blocker: 'first redemption' }),
    member('second', { canEnd: true }),
    member('third', { state: 'ENDED', canRestore: true }),
  ],
};

const answer = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => body,
});

const fetchMock = () => global.fetch as jest.Mock;
const posts = () =>
  fetchMock().mock.calls.filter(([, init]) => init?.method === 'POST');

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn(async () => answer(cluster)) as jest.Mock;
  localStorage.setItem(
    LOCALE_STORAGE_KEY,
    JSON.stringify({
      countryCode: 'US',
      language: 'en-US',
      timezone: 'UTC',
      dateFormat: 'MDY',
      timeFormat: '12h',
      currency: 'USD',
    })
  );
});

describe('SampleClusterMembers', () => {
  it('says what was done automatically', async () => {
    fetchMock().mockResolvedValue(
      answer({
        exemptReasons: [],
        members: [
          member('second', {
            state: 'ENDED',
            endedAutomatically: true,
            suspendedAutomatically: true,
          }),
        ],
      })
    );

    render(<SampleClusterMembers alertId="fa-1" />);

    expect(await screen.findByText('Ended automatically')).toBeInTheDocument();
    expect(screen.queryByText('Ended by Admin')).not.toBeInTheDocument();
    expect(
      screen.getByText('Account suspended automatically')
    ).toBeInTheDocument();
  });

  it('lists the accounts with their sample state', async () => {
    render(<SampleClusterMembers alertId="fa-1" />);

    expect(await screen.findByText('second@example.com')).toBeInTheDocument();
    expect(fetchMock()).toHaveBeenCalledWith(
      '/api/admin/fraud-alerts/fa-1/samples'
    );
    expect(screen.getByText('First redemption')).toBeInTheDocument();
    expect(screen.getByText('Ended by Admin')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'End sample' })).toHaveLength(
      1
    );
    expect(
      screen.getAllByRole('button', { name: 'Restore sample' })
    ).toHaveLength(1);
  });

  it.each([
    ['End sample', 'End this sample', 'end-sample', 'second'],
    ['Restore sample', 'Restore this sample', 'restore-sample', 'third'],
  ])(
    '%s asks for a reason first, then posts and reads again',
    async (open, confirm, path, userId) => {
      const user = userEvent.setup();
      render(<SampleClusterMembers alertId="fa-1" />);

      await user.click(await screen.findByRole('button', { name: open }));
      const press = screen.getByRole('button', { name: confirm });
      expect(press).toBeDisabled();
      expect(posts()).toHaveLength(0);

      await user.type(screen.getByLabelText(/reason/i), '  short  ');
      expect(press).toBeDisabled();

      await user.clear(screen.getByLabelText(/reason/i));
      await user.type(screen.getByLabelText(/reason/i), '  same person  ');
      await user.click(press);

      await waitFor(() => expect(posts()).toHaveLength(1));
      expect(posts()[0]).toEqual([
        `/api/admin/fraud-alerts/fa-1/${path}`,
        expect.objectContaining({
          body: JSON.stringify({ userId, reason: 'same person' }),
        }),
      ]);
      // the list is read again after the change
      await waitFor(() =>
        expect(
          fetchMock().mock.calls.filter(([url]) =>
            String(url).endsWith('/samples')
          )
        ).toHaveLength(2)
      );
    }
  );

  it('posts nothing when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    render(<SampleClusterMembers alertId="fa-1" />);

    await user.click(await screen.findByRole('button', { name: 'End sample' }));
    await user.click(screen.getByRole('button', { name: /cancel/i }));

    expect(posts()).toHaveLength(0);
  });

  it('shows why the server refused', async () => {
    const user = userEvent.setup();
    fetchMock().mockImplementation(async (_url, init) =>
      init?.method === 'POST'
        ? answer({ error: 'This cluster is exempt' }, 409)
        : answer(cluster)
    );
    render(<SampleClusterMembers alertId="fa-1" />);

    await user.click(await screen.findByRole('button', { name: 'End sample' }));
    await user.type(screen.getByLabelText(/reason/i), 'same person');
    await user.click(screen.getByRole('button', { name: 'End this sample' }));

    expect(
      await screen.findByText('This cluster is exempt')
    ).toBeInTheDocument();
  });

  it('says why an exempt cluster has no button', async () => {
    fetchMock().mockResolvedValue(
      answer({
        exemptReasons: ['paying account'],
        members: [member('first', { first: true }), member('second')],
      })
    );
    render(<SampleClusterMembers alertId="fa-1" />);

    expect(await screen.findByText(/paying account/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'End sample' })
    ).not.toBeInTheDocument();
  });

  it('shows an error when the list cannot be read', async () => {
    fetchMock().mockResolvedValue(answer({ error: 'Nope' }, 500));
    render(<SampleClusterMembers alertId="fa-1" />);

    expect(await screen.findByText('Nope')).toBeInTheDocument();
  });
});
