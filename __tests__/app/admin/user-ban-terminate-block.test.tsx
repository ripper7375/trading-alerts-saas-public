/**
 * UB-5b: the Terminate dialog lists what can be kept to block new sign-ups, with how many other
 * accounts use each, and sends only the ticked kinds.
 */

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CaseActions } from '@/components/admin/user-ban/case-actions';
import type { BanCaseDetail } from '@/lib/admin/user-ban/types';

const BASE = '/api/admin/user-ban/cases/BC-ABC123';
const mockFetch = jest.fn();
let candidates: unknown = null;
let listStatus = 200;

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);
}

const detail = {
  case: {
    ref: 'BC-ABC123',
    status: 'OPEN',
    version: 3,
    terminationRequestedBy: null,
    undoUntil: null,
  },
  user: { accountStatus: 'BANNED' },
  appeal: null,
  billing: null,
  subscription: null,
  terminateBilling: 'none',
} as unknown as BanCaseDetail;

beforeEach(() => {
  listStatus = 200;
  candidates = [
    { kind: 'DEVICE_ID', others: 0, suggested: true },
    { kind: 'EMAIL', others: 3, suggested: true },
    { kind: 'IP', others: 2, suggested: false },
  ];
  mockFetch.mockReset().mockImplementation((url: string) => {
    if (url === `${BASE}/block-candidates`) {
      return respond({ candidates }, listStatus);
    }
    if (url === '/api/admin/user-ban/step-up') {
      return respond({ stepUpToken: 'proof' });
    }
    return respond({ outcome: 'terminated', gate: 'synced' });
  });
  global.fetch = mockFetch;
});

async function open() {
  const user = userEvent.setup();
  render(
    <CaseActions detail={detail} disabled={false} onSettled={jest.fn()} />
  );
  await user.click(screen.getByRole('button', { name: 'Terminate…' }));
  return user;
}

async function submit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Reason'), 'repeated attacks');
  await user.type(
    screen.getByLabelText('Type TERMINATE BC-ABC123 to confirm'),
    'TERMINATE BC-ABC123'
  );
  await user.type(screen.getByLabelText(/authenticator code/i), '123456');
  await user.click(screen.getByRole('button', { name: 'Terminate account' }));
}

const terminated = (): Record<string, unknown> =>
  JSON.parse(
    mockFetch.mock.calls.find(([url]) => url === `${BASE}/terminate`)![1]
      .body as string
  );

describe('the block list of the Terminate dialog', () => {
  it('ticks what is suggested and shows how many others use each', async () => {
    await open();

    expect(
      await screen.findByRole('checkbox', { name: /Browser cookie/ })
    ).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: /E-mail address/ })
    ).toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: /IP address/ })
    ).not.toBeChecked();
    expect(screen.getByText(/3 other active accounts/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Social/ })).toBeNull();
  });

  it('sends the ticked kinds and nothing else about them', async () => {
    const user = await open();

    await user.click(
      await screen.findByRole('checkbox', { name: /E-mail address/ })
    );
    await user.click(screen.getByRole('checkbox', { name: /IP address/ }));
    await submit(user);

    expect(terminated()).toEqual({
      expectedVersion: 3,
      reason: 'repeated attacks',
      confirmation: 'TERMINATE BC-ABC123',
      block: ['DEVICE_ID', 'IP'],
    });
  });

  it('says so, and blocks nothing, when the list cannot be loaded', async () => {
    listStatus = 503;
    const user = await open();

    expect(
      await screen.findByText(/nothing will be blocked/i)
    ).toBeInTheDocument();
    await submit(user);

    // No field at all: an operation-service from before the block list accepts the call.
    expect(terminated()).not.toHaveProperty('block');
  });
});
