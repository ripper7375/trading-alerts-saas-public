/**
 * The User Ban console's actions (order UB-3, section 5.3): what each dialog demands before it
 * sends, what it sends, and what the page does with the answer. A refusal is read from `code`, and
 * no write is ever sent twice.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BanCaseDetailView } from '@/components/admin/user-ban/case-detail';
import { ManualBanButton } from '@/components/admin/user-ban/manual-ban';
import type { BanCandidate, BanCaseDetail } from '@/lib/admin/user-ban/types';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({ formatDateTime: (value: string) => `@${value}` }),
  useOptionalTranslation: () => (_key: string, fallback?: string) =>
    fallback ?? _key,
  Translated: ({ fallback }: { fallback: string }) => fallback,
}));

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const REF = 'BC-ABC123';
const CASE_URL = `/api/admin/user-ban/cases/${REF}`;
const STEP_UP_URL = '/api/admin/user-ban/step-up';

const mockFetch = jest.fn();

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);
}

function detail(
  overrides: {
    case?: Partial<BanCaseDetail['case']>;
    accountStatus?: string;
    subscription?: BanCaseDetail['subscription'];
    gate?: BanCaseDetail['gate'];
    billing?: BanCaseDetail['billing'];
    terminateBilling?: BanCaseDetail['terminateBilling'];
    appeal?: BanCaseDetail['appeal'];
  } = {}
): BanCaseDetail {
  return {
    case: {
      ref: REF,
      status: 'OPEN',
      trigger: 'MANUAL_ADMIN',
      mode: 'manual',
      ruleIds: [],
      score: 0,
      summary: 'Manual ban: scraping',
      accountTakeoverHint: false,
      bannedAt: '2026-12-25T10:04:00.000Z',
      bannedBy: null,
      seenAt: '2026-12-25T11:00:00.000Z',
      resolution: null,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
      undoUntil: null,
      probationUntil: null,
      terminationRequestedBy: null,
      terminationRequestedAt: null,
      version: 3,
      ...overrides.case,
    },
    user: {
      id: 'user-1',
      name: 'Alice',
      email: 'alice@example.com',
      tier: 'PRO',
      role: 'USER',
      accountStatus: overrides.accountStatus ?? 'BANNED',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    subscription:
      overrides.subscription === undefined ? null : overrides.subscription,
    billing: overrides.billing ?? null,
    terminateBilling: overrides.terminateBilling ?? 'none',
    affiliate: null,
    reseller: null,
    deletionRequest: null,
    appeal: overrides.appeal ?? null,
    evidence: [],
    audit: [],
    linkedAccounts: [],
    gate: overrides.gate ?? { state: 'match', shouldBeClosed: true },
  };
}

const liveStripe: BanCaseDetail['subscription'] = {
  status: 'ACTIVE',
  planType: 'MONTHLY',
  provider: 'STRIPE',
  renewsAt: '2027-01-10T00:00:00.000Z',
  cancelAtPeriodEnd: false,
  stripeSubscriptionId: 'sub_123',
};

/** GETs of the case answer `current`; every POST answers what `posts` holds for its URL. */
let current: BanCaseDetail;
let posts: Record<string, () => Promise<Response>>;

beforeEach(() => {
  jest.clearAllMocks();
  current = detail();
  posts = {
    [STEP_UP_URL]: () => respond({ stepUpToken: 'proof-token' }),
  };
  mockFetch.mockReset();
  mockFetch.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const answer = posts[url];
      if (!answer) throw new Error(`unexpected POST ${url}`);
      return answer();
    }
    // The Terminate dialog's block list (UB-5b): its own tests are in the block test.
    if (url.endsWith('/block-candidates')) {
      return respond({ candidates: [] });
    }
    return respond(current);
  });
  global.fetch = mockFetch;
});

const writes = () =>
  mockFetch.mock.calls.filter(([, init]) => init?.method === 'POST');
const written = (url: string) => writes().filter(([to]) => to === url);
const sentBody = (url: string) => JSON.parse(written(url)[0]![1].body);
const loads = () =>
  mockFetch.mock.calls.filter(
    ([url, init]) => url === CASE_URL && !init?.method
  ).length;

async function open(buttonName: string | RegExp) {
  const user = userEvent.setup();
  render(<BanCaseDetailView caseRef={REF} />);
  await user.click(await screen.findByRole('button', { name: buttonName }));
  const dialog = await screen.findByRole('dialog');
  return { user, dialog: within(dialog) };
}

const notice = () => screen.findByTestId('action-notice');

describe('which actions a case offers', () => {
  const offered = async () => {
    render(<BanCaseDetailView caseRef={REF} />);
    await screen.findByText('alice@example.com');
    return screen.queryAllByRole('button').map((button) => button.textContent);
  };

  it('an open ban: unban, terminate, note', async () => {
    expect(await offered()).toEqual(['Unban', 'Terminate…', 'Add note']);
  });

  it('a requested termination: approve and cancel the request', async () => {
    current = detail({
      case: {
        terminationRequestedBy: { id: 'a', name: 'Ada', email: null },
        terminationRequestedAt: '2026-12-26T00:00:00.000Z',
      },
    });
    expect(await offered()).toEqual([
      'Unban',
      'Approve termination…',
      'Cancel request',
      'Add note',
    ]);
  });

  it('a terminated case inside the window: undo', async () => {
    current = detail({
      case: {
        status: 'TERMINATED',
        undoUntil: new Date(Date.now() + 3_600_000).toISOString(),
      },
      accountStatus: 'TERMINATED',
    });
    expect(await offered()).toEqual(['Undo termination…', 'Add note']);
  });

  it.each([
    [
      'a terminated case after the window',
      { status: 'TERMINATED', undoUntil: '2020-01-01T00:00:00.000Z' },
      'TERMINATED',
    ],
    ['an unbanned case', { status: 'UNBANNED' }, 'ACTIVE'],
  ])('%s: a note only', async (_name, banCase, accountStatus) => {
    current = detail({ case: banCase, accountStatus });
    expect(await offered()).toEqual(['Add note']);
  });
});

const appealOf = (status: string): BanCaseDetail['appeal'] => ({
  status,
  message: 'I did nothing wrong. Please look again.',
  addendum: null,
  locale: 'en',
  submittedAt: '2026-12-27T01:00:00.000Z',
  reviewedAt: null,
  reviewedBy: null,
});

describe('keep suspended', () => {
  const URL = `${CASE_URL}/keep-suspended`;

  beforeEach(() => {
    current = detail({
      case: { status: 'APPEALED' },
      appeal: appealOf('PENDING'),
    });
  });

  it('is offered only while an appeal waits on a banned account', async () => {
    const offered = async (next: BanCaseDetail) => {
      current = next;
      const view = render(<BanCaseDetailView caseRef={REF} />);
      await screen.findByText('alice@example.com');
      const found = screen.queryByRole('button', { name: 'Keep suspended' });
      view.unmount();
      return found !== null;
    };
    const appealed = { case: { status: 'APPEALED' } };

    expect(
      await offered(detail({ ...appealed, appeal: appealOf('PENDING') }))
    ).toBe(true);
    expect(
      await offered(detail({ ...appealed, appeal: appealOf('REVIEWED') }))
    ).toBe(false);
    expect(await offered(detail())).toBe(false);
    expect(
      await offered(
        detail({
          case: { status: 'UNBANNED' },
          accountStatus: 'ACTIVE',
          appeal: appealOf('PENDING'),
        })
      )
    ).toBe(false);
  });

  it('sends the version without a note, says what happened and reloads', async () => {
    posts[URL] = () => respond({ outcome: 'kept', caseRef: REF });
    const { user, dialog } = await open('Keep suspended');

    await user.click(dialog.getByRole('button', { name: 'Keep suspended' }));

    expect(await notice()).toHaveTextContent(
      'The appeal is answered. The account stays banned.'
    );
    expect(written(URL)).toHaveLength(1);
    expect(sentBody(URL)).toEqual({ expectedVersion: 3 });
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(loads()).toBe(2));
  });

  it('sends a trimmed note when one is written', async () => {
    posts[URL] = () => respond({ outcome: 'kept', caseRef: REF });
    const { user, dialog } = await open('Keep suspended');

    await user.type(dialog.getByLabelText('Note (optional)'), '  repeat  ');
    await user.click(dialog.getByRole('button', { name: 'Keep suspended' }));

    await notice();
    expect(sentBody(URL)).toEqual({ expectedVersion: 3, note: 'repeat' });
  });

  it('says when the appeal was already answered', async () => {
    posts[URL] = () => respond({ outcome: 'already_kept', caseRef: REF });
    const { user, dialog } = await open('Keep suspended');

    await user.click(dialog.getByRole('button', { name: 'Keep suspended' }));

    expect(await notice()).toHaveTextContent(
      'This appeal was already answered.'
    );
  });

  it.each([
    ['NO_WAITING_APPEAL', 'No appeal is waiting on this case.'],
    ['NOT_BANNED', 'This account is not banned, so nothing was changed.'],
    ['CASE_VERSION_CONFLICT', 'This case has changed since it was loaded.'],
  ])('words the refusal %s and reloads', async (code, text) => {
    posts[URL] = () => respond({ code, error: 'refused' }, 409);
    const { user, dialog } = await open('Keep suspended');

    await user.click(dialog.getByRole('button', { name: 'Keep suspended' }));

    expect(await notice()).toHaveTextContent(text);
    expect(written(URL)).toHaveLength(1);
    await waitFor(() => expect(loads()).toBe(2));
  });
});

describe('unban', () => {
  it('needs a reason, sends it with the version, warns about the 30 seconds and reloads', async () => {
    posts[`${CASE_URL}/unban`] = () =>
      respond({ outcome: 'unbanned', caseRef: REF, gate: 'synced' });
    const changed = jest.fn();
    window.addEventListener('user-ban:changed', changed);
    const { user, dialog } = await open('Unban');

    expect(
      dialog.getByText(/sign-in may take up to 30 seconds/i)
    ).toBeInTheDocument();
    const submit = dialog.getByRole('button', { name: 'Unban account' });
    expect(submit).toBeDisabled();
    await user.type(dialog.getByLabelText('Reason'), 'false positive');
    await user.click(submit);

    expect(await notice()).toHaveTextContent(/unbanned/i);
    expect(sentBody(`${CASE_URL}/unban`)).toEqual({
      expectedVersion: 3,
      note: 'false positive',
    });
    expect(written(STEP_UP_URL)).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(loads()).toBe(2));
    expect(changed).toHaveBeenCalled();
    window.removeEventListener('user-ban:changed', changed);
  });

  it.each([
    [409, { code: 'CASE_VERSION_CONFLICT' }, /has changed/i],
    [409, { code: 'CASE_NOT_OPEN' }, /already closed/i],
    [504, { error: 'The ban service did not answer' }, /not known whether/i],
    [500, { error: 'Something went wrong' }, /not known whether/i],
  ])(
    'on a %i it says so, reloads and does not retry',
    async (status, body, text) => {
      posts[`${CASE_URL}/unban`] = () => respond(body, status);
      const { user, dialog } = await open('Unban');
      await user.type(dialog.getByLabelText('Reason'), 'false positive');
      await user.click(dialog.getByRole('button', { name: 'Unban account' }));

      expect(await notice()).toHaveTextContent(text);
      expect(screen.queryByRole('dialog')).toBeNull();
      await waitFor(() => expect(loads()).toBe(2));
      expect(written(`${CASE_URL}/unban`)).toHaveLength(1);
    }
  );

  it('treats a broken connection as an unknown outcome', async () => {
    posts[`${CASE_URL}/unban`] = () => Promise.reject(new Error('offline'));
    const { user, dialog } = await open('Unban');
    await user.type(dialog.getByLabelText('Reason'), 'false positive');
    await user.click(dialog.getByRole('button', { name: 'Unban account' }));

    expect(await notice()).toHaveTextContent(/not known whether/i);
    expect(written(`${CASE_URL}/unban`)).toHaveLength(1);
  });

  it('says when the live gate was not updated', async () => {
    posts[`${CASE_URL}/unban`] = () =>
      respond({ outcome: 'unbanned', caseRef: REF, gate: 'failed' });
    const { user, dialog } = await open('Unban');
    await user.type(dialog.getByLabelText('Reason'), 'false positive');
    await user.click(dialog.getByRole('button', { name: 'Unban account' }));

    expect(await notice()).toHaveTextContent(/live gate was not updated/i);
  });
});

describe('terminate', () => {
  async function fill(
    user: ReturnType<typeof userEvent.setup>,
    dialog: ReturnType<typeof within>,
    typed = `TERMINATE ${REF}`
  ) {
    await user.type(dialog.getByLabelText('Reason'), 'repeated abuse');
    await user.type(
      dialog.getByLabelText(`Type TERMINATE ${REF} to confirm`),
      typed
    );
    await user.type(dialog.getByLabelText('Authenticator code'), '123456');
  }

  it('says what really happens, including what does not', async () => {
    const { dialog } = await open('Terminate…');
    for (const text of [
      /account is deactivated/i,
      /sessions end/i,
      /affiliate profile becomes inactive/i,
      /reseller profile stays suspended/i,
      /pending account deletion is cancelled/i,
      /nothing renews in Stripe/i,
      /recognise a new sign-up/i,
    ]) {
      expect(dialog.getByText(text)).toBeInTheDocument();
    }
  });

  it.each(['terminate BC-ABC123', 'TERMINATE BC-ABC12', 'TERMINATE'])(
    'does not send with the typed text "%s"',
    async (typed) => {
      const { user, dialog } = await open('Terminate…');
      await fill(user, dialog, typed);
      expect(
        dialog.getByRole('button', { name: 'Terminate account' })
      ).toBeDisabled();
    }
  );

  it('trades the code for a proof and sends it in the header', async () => {
    posts[`${CASE_URL}/terminate`] = () =>
      respond({ outcome: 'terminated', caseRef: REF, gate: 'synced' });
    const { user, dialog } = await open('Terminate…');
    await fill(user, dialog);
    await user.click(dialog.getByRole('button', { name: 'Terminate account' }));

    expect(await notice()).toHaveTextContent(/terminated/i);
    expect(sentBody(STEP_UP_URL)).toEqual({ code: '123456' });
    expect(sentBody(`${CASE_URL}/terminate`)).toEqual({
      expectedVersion: 3,
      reason: 'repeated abuse',
      confirmation: `TERMINATE ${REF}`,
    });
    expect(written(`${CASE_URL}/terminate`)[0]![1].headers).toMatchObject({
      'X-UserBan-Step-Up': 'proof-token',
    });
  });

  it('says the subscription is stopped and then cancelled, with no tick', async () => {
    current = detail({
      subscription: liveStripe,
      terminateBilling: 'automatic',
    });
    const { dialog } = await open('Terminate…');

    expect(
      dialog.getByText(/stops renewing now and is cancelled/i)
    ).toBeInTheDocument();
    expect(dialog.getByText(/no refund/i)).toBeInTheDocument();
    expect(dialog.queryByRole('checkbox')).toBeNull();
    expect(dialog.queryByText(/within 24 hours/i)).toBeNull();
  });

  it('warns when the period ends inside the undo window', async () => {
    current = detail({
      subscription: {
        ...liveStripe!,
        renewsAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
      terminateBilling: 'automatic',
    });
    const { dialog } = await open('Terminate…');

    expect(dialog.getByText(/within 24 hours/i)).toBeInTheDocument();
  });

  it('a subscription that needs a person also needs the billing tick', async () => {
    current = detail({
      subscription: liveStripe,
      terminateBilling: 'by_hand',
    });
    const { user, dialog } = await open('Terminate…');
    await fill(user, dialog);

    expect(dialog.getByText('sub_123')).toBeInTheDocument();
    const submit = dialog.getByRole('button', { name: 'Terminate account' });
    expect(submit).toBeDisabled();
    await user.click(
      dialog.getByRole('checkbox', { name: /I will cancel it in Stripe/i })
    );
    expect(submit).toBeEnabled();
  });

  it('a cancelled subscription needs no tick', async () => {
    current = detail({
      subscription: { ...liveStripe!, status: 'CANCELED' },
      terminateBilling: 'none',
    });
    const { dialog } = await open('Terminate…');
    expect(dialog.queryByRole('checkbox')).toBeNull();
  });

  it('a wrong code keeps the dialog open and sends no termination', async () => {
    posts[STEP_UP_URL] = () => respond({ code: 'INVALID_CODE' }, 400);
    const { user, dialog } = await open('Terminate…');
    await fill(user, dialog);
    await user.click(dialog.getByRole('button', { name: 'Terminate account' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      /wrong or was already used/i
    );
    expect(written(`${CASE_URL}/terminate`)).toHaveLength(0);
    // the spent code is cleared
    expect(dialog.getByLabelText('Authenticator code')).toHaveValue('');
  });

  it('a step-up 401 is shown in the dialog, not taken as a sign-out', async () => {
    posts[`${CASE_URL}/terminate`] = () =>
      respond({ code: 'STEP_UP_REQUIRED' }, 401);
    const { user, dialog } = await open('Terminate…');
    await fill(user, dialog);
    await user.click(dialog.getByRole('button', { name: 'Terminate account' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent(
      /enter a new authenticator code/i
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('says when the termination is only requested', async () => {
    posts[`${CASE_URL}/terminate`] = () =>
      respond({ outcome: 'requested', caseRef: REF, gate: 'synced' });
    const { user, dialog } = await open('Terminate…');
    await fill(user, dialog);
    await user.click(dialog.getByRole('button', { name: 'Terminate account' }));

    expect(await notice()).toHaveTextContent(/another administrator/i);
  });
});

describe('undo, cancel request, note and re-sync', () => {
  it('undo needs a code and sends the version', async () => {
    current = detail({
      case: {
        status: 'TERMINATED',
        undoUntil: new Date(Date.now() + 3_600_000).toISOString(),
      },
      accountStatus: 'TERMINATED',
    });
    posts[`${CASE_URL}/undo-terminate`] = () =>
      respond({
        outcome: 'restored_to_banned',
        caseRef: REF,
        gate: 'synced',
      });
    const { user, dialog } = await open('Undo termination…');
    const submit = dialog.getByRole('button', { name: 'Undo termination' });
    expect(submit).toBeDisabled();
    await user.type(dialog.getByLabelText('Authenticator code'), '654321');
    await user.click(submit);

    expect(await notice()).toHaveTextContent(/banned again/i);
    expect(sentBody(`${CASE_URL}/undo-terminate`)).toEqual({
      expectedVersion: 3,
    });
    expect(written(`${CASE_URL}/undo-terminate`)[0]![1].headers).toMatchObject({
      'X-UserBan-Step-Up': 'proof-token',
    });
  });

  it('cancels a termination request', async () => {
    current = detail({
      case: {
        terminationRequestedBy: { id: 'a', name: 'Ada', email: null },
      },
    });
    posts[`${CASE_URL}/cancel-termination`] = () =>
      respond({ outcome: 'cancelled', caseRef: REF });
    const user = userEvent.setup();
    render(<BanCaseDetailView caseRef={REF} />);
    await user.click(
      await screen.findByRole('button', { name: 'Cancel request' })
    );

    expect(await notice()).toHaveTextContent(/request was cancelled/i);
    expect(sentBody(`${CASE_URL}/cancel-termination`)).toEqual({
      expectedVersion: 3,
    });
  });

  it('adds a note', async () => {
    posts[`${CASE_URL}/note`] = () => respond({ caseRef: REF });
    const { user, dialog } = await open('Add note');
    const submit = dialog.getByRole('button', { name: 'Save note' });
    expect(submit).toBeDisabled();
    await user.type(dialog.getByLabelText('Note'), 'called the user');
    await user.click(submit);

    expect(await notice()).toHaveTextContent(/note added/i);
    expect(sentBody(`${CASE_URL}/note`)).toEqual({ text: 'called the user' });
  });

  it('offers Re-sync only when the gate is not as the database says', async () => {
    current = detail({ gate: { state: 'mismatch', shouldBeClosed: true } });
    posts[`${CASE_URL}/resync`] = () => {
      current = detail();
      return respond({ caseRef: REF, gate: 'synced' });
    };
    const user = userEvent.setup();
    render(<BanCaseDetailView caseRef={REF} />);
    await user.click(await screen.findByRole('button', { name: 'Re-sync' }));

    expect(await notice()).toHaveTextContent(/live gate was updated/i);
    await waitFor(() =>
      expect(screen.queryByTestId('gate-warning')).toBeNull()
    );
    expect(screen.queryByRole('button', { name: 'Re-sync' })).toBeNull();
  });
});

describe('manual ban', () => {
  const candidate = (
    id: string,
    email: string,
    blocked: BanCandidate['blocked'] = null
  ): BanCandidate => ({
    id,
    email,
    name: null,
    tier: 'FREE',
    blocked,
  });

  const users = [
    candidate('u-free', 'free@example.com'),
    candidate('u-admin', 'boss@example.com', 'ADMIN'),
    candidate('u-banned', 'gone@example.com', 'BANNED'),
    candidate('u-closed', 'closed@example.com', 'TERMINATED'),
  ];

  async function search() {
    const user = userEvent.setup();
    render(<ManualBanButton />);
    await user.click(screen.getByRole('button', { name: 'Manual ban' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.type(
      dialog.getByLabelText('Search by name or e-mail'),
      'example'
    );
    await user.click(dialog.getByRole('button', { name: 'Search' }));
    await dialog.findByText('free@example.com');
    return { user, dialog };
  }

  beforeEach(() => {
    mockFetch.mockImplementation((url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return posts[url]!();
      return respond({ users });
    });
  });

  it('disables admins and barred accounts, each with the reason', async () => {
    const { dialog } = await search();

    expect(mockFetch.mock.calls[0]![0]).toBe(
      '/api/admin/user-ban/manual-ban?q=example'
    );
    expect(dialog.getByRole('radio', { name: /free@example/ })).toBeEnabled();
    for (const [email, reason] of [
      ['boss@example.com', /administrator/i],
      ['gone@example.com', /already banned/i],
      ['closed@example.com', /terminated/i],
    ] as const) {
      const radio = dialog.getByRole('radio', { name: new RegExp(email) });
      expect(radio).toBeDisabled();
      expect(radio.closest('li')).toHaveTextContent(reason);
    }
  });

  it('bans the chosen account with the reason and opens the case', async () => {
    posts['/api/admin/user-ban/manual-ban'] = () =>
      respond({ outcome: 'banned', caseRef: REF, gate: 'synced' });
    const { user, dialog } = await search();

    const submit = dialog.getByRole('button', { name: 'Ban account' });
    expect(submit).toBeDisabled();
    await user.click(dialog.getByRole('radio', { name: /free@example/ }));
    await user.type(dialog.getByLabelText('Reason'), 'scraping');
    await user.click(submit);

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(`/admin/user-ban/${REF}`)
    );
    expect(sentBody('/api/admin/user-ban/manual-ban')).toEqual({
      userId: 'u-free',
      reason: 'scraping',
    });
  });

  it.each([
    [409, { code: 'TARGET_ALLOWLISTED' }, /allow-list/i],
    [504, {}, /not known whether/i],
  ])(
    'on a %i says why, stays open and does not retry',
    async (status, body, text) => {
      posts['/api/admin/user-ban/manual-ban'] = () => respond(body, status);
      const { user, dialog } = await search();
      await user.click(dialog.getByRole('radio', { name: /free@example/ }));
      await user.type(dialog.getByLabelText('Reason'), 'scraping');
      await user.click(dialog.getByRole('button', { name: 'Ban account' }));

      expect(await dialog.findByRole('alert')).toHaveTextContent(text);
      expect(written('/api/admin/user-ban/manual-ban')).toHaveLength(1);
      expect(mockPush).not.toHaveBeenCalled();
    }
  );

  it('after an unknown outcome drops the choice, so a second ban needs a new search', async () => {
    posts['/api/admin/user-ban/manual-ban'] = () => respond({}, 504);
    const { user, dialog } = await search();
    await user.click(dialog.getByRole('radio', { name: /free@example/ }));
    await user.type(dialog.getByLabelText('Reason'), 'scraping');
    await user.click(dialog.getByRole('button', { name: 'Ban account' }));

    await dialog.findByRole('alert');
    expect(dialog.queryByRole('radio')).toBeNull();
    expect(dialog.getByRole('button', { name: 'Ban account' })).toBeDisabled();
  });

  it('cannot be dismissed while the ban is on its way', async () => {
    // never answers: the call is still in flight
    posts['/api/admin/user-ban/manual-ban'] = () => new Promise(() => {});
    const { user, dialog } = await search();
    await user.click(dialog.getByRole('radio', { name: /free@example/ }));
    await user.type(dialog.getByLabelText('Reason'), 'scraping');
    await user.click(dialog.getByRole('button', { name: 'Ban account' }));

    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('billing of a banned account (order UB-3e)', () => {
  const paused = {
    paused: true,
    status: 'synced' as const,
    note: null,
    failing: false,
  };

  async function buttons() {
    render(<BanCaseDetailView caseRef={REF} />);
    await screen.findByText('alice@example.com');
    return screen.queryAllByRole('button').map((button) => button.textContent);
  }

  it('offers Pause billing for a live Stripe subscription', async () => {
    current = detail({ subscription: liveStripe });
    expect(await buttons()).toEqual([
      'Unban',
      'Terminate…',
      'Pause billing',
      'Add note',
    ]);
  });

  it('offers Resume billing while the case holds a pause', async () => {
    current = detail({ subscription: liveStripe, billing: paused });
    expect(await buttons()).toContain('Resume billing');
    expect(screen.getByText(/paused by this case/i)).toBeInTheDocument();
  });

  it('pauses with a reason and the version', async () => {
    current = detail({ subscription: liveStripe });
    posts[`${CASE_URL}/billing-pause`] = () =>
      respond({ outcome: 'paused', caseRef: REF });
    const { user, dialog } = await open('Pause billing');

    expect(dialog.getByText(/drafts/i)).toBeInTheDocument();
    const submit = dialog.getByRole('button', { name: 'Pause billing' });
    expect(submit).toBeDisabled();
    await user.type(dialog.getByLabelText('Reason'), 'renewal is close');
    await user.click(submit);

    expect(await notice()).toHaveTextContent(/billing paused/i);
    expect(sentBody(`${CASE_URL}/billing-pause`)).toEqual({
      expectedVersion: 3,
      reason: 'renewal is close',
    });
  });

  it('says in words why Stripe must be changed by hand', async () => {
    current = detail({ subscription: liveStripe });
    posts[`${CASE_URL}/billing-pause`] = () =>
      respond(
        {
          code: 'BILLING_BY_HAND',
          error: 'Change this subscription in the Stripe Dashboard (SCHEDULE)',
        },
        409
      );
    const { user, dialog } = await open('Pause billing');
    await user.type(dialog.getByLabelText('Reason'), 'renewal is close');
    await user.click(dialog.getByRole('button', { name: 'Pause billing' }));

    expect(await notice()).toHaveTextContent(/stripe dashboard \(schedule\)/i);
  });

  it.each([
    ['pending', /not yet changed in stripe/i],
    ['by_hand', /by hand in the stripe dashboard/i],
  ])('warns after an unban when billing is %s', async (billing, words) => {
    posts[`${CASE_URL}/unban`] = () =>
      respond({
        outcome: 'unbanned',
        caseRef: REF,
        gate: 'synced',
        billing,
      });
    const { user, dialog } = await open('Unban');
    await user.type(dialog.getByLabelText('Reason'), 'false positive');
    await user.click(dialog.getByRole('button', { name: 'Unban account' }));

    expect(await notice()).toHaveTextContent(words);
  });

  it.each([
    [
      { status: 'scheduled' as const, note: null, failing: false },
      /renewal is stopped/i,
    ],
    [
      { status: 'pending' as const, note: 'STRIPE_ERROR', failing: true },
      /stripe has not taken the change/i,
    ],
    [
      { status: 'by_hand' as const, note: 'SCHEDULE', failing: false },
      /has a schedule/i,
    ],
  ])('shows the billing state %o', async (state, words) => {
    current = detail({
      subscription: liveStripe,
      billing: { paused: false, ...state },
    });
    render(<BanCaseDetailView caseRef={REF} />);

    expect(await screen.findByText(words)).toBeInTheDocument();
  });
});

describe('billing when Stripe does not answer', () => {
  it('says so instead of an unknown outcome', async () => {
    current = detail({ subscription: liveStripe });
    posts[`${CASE_URL}/billing-pause`] = () =>
      respond({ code: 'BILLING_UNAVAILABLE', error: 'x' }, 502);
    const { user, dialog } = await open('Pause billing');
    await user.type(dialog.getByLabelText('Reason'), 'renewal is close');
    await user.click(dialog.getByRole('button', { name: 'Pause billing' }));

    expect(await notice()).toHaveTextContent(/stripe did not answer/i);
  });
});

describe('an invoice Stripe is still retrying (order UB-3e)', () => {
  it.each(['PAST_DUE', 'UNPAID'])(
    'is warned about on a %s subscription',
    async (status) => {
      current = detail({ subscription: { ...liveStripe!, status } });
      render(<BanCaseDetailView caseRef={REF} />);

      expect(
        await screen.findByText(/retrying an unpaid invoice/i)
      ).toBeInTheDocument();
    }
  );

  it('is not mentioned for a paid-up subscription', async () => {
    current = detail({ subscription: liveStripe });
    render(<BanCaseDetailView caseRef={REF} />);
    await screen.findByText('alice@example.com');

    expect(screen.queryByText(/unpaid invoice/i)).toBeNull();
  });
});
