/**
 * UB-5c: the sign-up guard's two screens of the User Ban console, "Blocked signups" and "Block
 * list", and their two actions.
 */

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AdminUserBanPage from '@/app/admin/user-ban/page';
import { BlockedEntries } from '@/components/admin/user-ban/blocked-entries';
import { BlockedSignups } from '@/components/admin/user-ban/blocked-signups';
import type {
  BanBlockList,
  BanSignupList,
  BanSignupRow,
} from '@/lib/admin/user-ban/types';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    formatDateTime: (value: string) => `@${value}`,
  }),
  // The dialog's close button asks for its word.
  useOptionalTranslation: () => (_key: string, fallback?: string) =>
    fallback ?? _key,
  Translated: ({ fallback }: { fallback: string }) => fallback,
}));
jest.mock('@/lib/auth/session', () => ({
  requireAdminPage: async () => ({ user: { id: 'admin-1' } }),
}));

const SIGNUPS_URL = '/api/admin/user-ban/signups';
const BLOCKS_URL = '/api/admin/user-ban/blocklist';
const STEP_UP_URL = '/api/admin/user-ban/step-up';

const mockFetch = jest.fn();
let posts: Record<string, () => Promise<Response>> = {};
let signups: BanSignupList;
let blocks: BanBlockList;

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);
}

const signup = (over: Partial<BanSignupRow> = {}): BanSignupRow => ({
  ref: 'SB-ABC123',
  createdAt: '2026-12-30T08:00:00.000Z',
  decision: 'BLOCK',
  score: 100,
  provider: 'twitter',
  cases: ['BC-AAAAAA', 'BC-BBBBBB'],
  status: 'OPEN',
  canAllow: true,
  ...over,
});

const signupList = (rows: BanSignupRow[]): BanSignupList => ({
  signups: rows,
  total: rows.length,
  page: 1,
  pageSize: 25,
  totalPages: 1,
});

const blockList: BanBlockList = {
  cases: [
    {
      caseRef: 'BC-AAAAAA',
      entries: [
        {
          id: 'entry-1',
          kind: 'DEVICE_ID',
          createdAt: '2026-12-20T00:00:00.000Z',
          expiresAt: null,
          shared: false,
        },
        {
          id: 'entry-2',
          kind: 'IP',
          createdAt: '2026-12-20T00:00:00.000Z',
          expiresAt: '2027-12-20T00:00:00.000Z',
          shared: true,
        },
      ],
    },
  ],
  total: 1,
  page: 1,
  pageSize: 25,
  totalPages: 1,
};

beforeEach(() => {
  jest.clearAllMocks();
  posts = { [STEP_UP_URL]: () => respond({ stepUpToken: 'proof-token' }) };
  signups = signupList([signup()]);
  blocks = blockList;
  mockFetch.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return posts[url]!();
    if (url.startsWith(SIGNUPS_URL)) return respond(signups);
    return respond(blocks);
  });
  global.fetch = mockFetch;
});

const sent = (url: string) =>
  mockFetch.mock.calls.filter(
    ([called, init]) => called === url && init?.method === 'POST'
  ) as [string, RequestInit][];

const loads = (base: string) =>
  mockFetch.mock.calls.filter(
    ([url, init]) => String(url).startsWith(base) && !init?.method
  );

describe('Blocked signups', () => {
  const open = async () => {
    render(<BlockedSignups query={{ page: 1 }} />);
    await screen.findByText('SB-ABC123');
    return userEvent.setup();
  };

  it('lists the reference, decision, score, method, cases and status', async () => {
    await open();

    const row = within(screen.getByText('SB-ABC123').closest('tr')!);
    expect(row.getByText('@2026-12-30T08:00:00.000Z')).toBeInTheDocument();
    expect(row.getByText('Block')).toBeInTheDocument();
    expect(row.getByText('100')).toBeInTheDocument();
    expect(row.getByText('X')).toBeInTheDocument();
    expect(row.getByRole('link', { name: 'BC-AAAAAA' })).toHaveAttribute(
      'href',
      '/admin/user-ban/BC-AAAAAA'
    );
    expect(row.getByRole('link', { name: 'BC-BBBBBB' })).toBeInTheDocument();
    expect(row.getByText('Open')).toBeInTheDocument();
    expect(mockFetch.mock.calls[0]![0]).toBe(`${SIGNUPS_URL}?page=1`);
  });

  it('searches by the reference and keeps it in the address', async () => {
    render(<BlockedSignups query={{ q: 'SB-ABC', page: 2 }} />);

    await screen.findByText('SB-ABC123');
    expect(mockFetch.mock.calls[0]![0]).toBe(`${SIGNUPS_URL}?page=2&q=SB-ABC`);
    expect(screen.getByLabelText('Search by reference')).toHaveValue('SB-ABC');
  });

  it('offers to allow only an open refusal', async () => {
    signups = signupList([
      signup({ canAllow: false, status: 'ALLOWED' }),
      signup({ ref: 'SB-DEF456' }),
    ]);
    await open();

    expect(
      within(screen.getByText('SB-ABC123').closest('tr')!).queryByRole('button')
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Allow SB-DEF456' })
    ).toBeInTheDocument();
  });

  it('allows it with a reason, says so and loads the list again', async () => {
    const url = `${SIGNUPS_URL}/SB-ABC123/allow`;
    posts[url] = () => respond({ outcome: 'allowed' });
    const user = await open();

    await user.click(screen.getByRole('button', { name: 'Allow SB-ABC123' }));
    const submit = screen.getByRole('button', { name: 'Allow this signup' });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText('Reason'), '  spoke to them  ');
    await user.click(submit);

    expect(await screen.findByTestId('action-notice')).toHaveTextContent(
      'for 7 days'
    );
    expect(JSON.parse(sent(url)[0]![1].body as string)).toEqual({
      reason: 'spoke to them',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(loads(SIGNUPS_URL)).toHaveLength(2);
  });

  it('says why it was refused', async () => {
    posts[`${SIGNUPS_URL}/SB-ABC123/allow`] = () =>
      respond({ code: 'SIGNUP_NOT_BLOCKED' }, 409);
    const user = await open();

    await user.click(screen.getByRole('button', { name: 'Allow SB-ABC123' }));
    await user.type(screen.getByLabelText('Reason'), 'spoke to them');
    await user.click(screen.getByRole('button', { name: 'Allow this signup' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'went through, so there is nothing to allow'
    );
  });

  it('says when there is nothing, and when it could not be loaded', async () => {
    signups = signupList([]);
    const { unmount } = render(<BlockedSignups query={{ page: 1 }} />);
    expect(await screen.findByText('No sign-ups here.')).toBeInTheDocument();
    unmount();

    mockFetch.mockImplementation(() => respond({}, 500));
    render(<BlockedSignups query={{ page: 1 }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be loaded'
    );
  });
});

describe('Block list', () => {
  const open = async () => {
    render(<BlockedEntries query={{ page: 1 }} />);
    await screen.findByRole('link', { name: 'BC-AAAAAA' });
    return userEvent.setup();
  };

  it('lists the entries of each case: kind, date, end and whether shared', async () => {
    await open();

    expect(screen.getByRole('link', { name: 'BC-AAAAAA' })).toHaveAttribute(
      'href',
      '/admin/user-ban/BC-AAAAAA'
    );
    const cookie = within(screen.getByText('Browser cookie').closest('tr')!);
    expect(cookie.getByText('No end')).toBeInTheDocument();
    expect(cookie.getByText('No')).toBeInTheDocument();
    const address = within(
      screen.getByText('IP address (ends after 12 months)').closest('tr')!
    );
    expect(address.getByText('@2027-12-20T00:00:00.000Z')).toBeInTheDocument();
    expect(address.getByText('Yes')).toBeInTheDocument();
    expect(mockFetch.mock.calls[0]![0]).toBe(`${BLOCKS_URL}?page=1`);
  });

  it('removes one entry with a reason and a fresh code', async () => {
    const url = `${BLOCKS_URL}/entry-2/remove`;
    posts[url] = () => respond({ outcome: 'removed' });
    const user = await open();

    await user.click(
      screen.getByRole('button', {
        name: 'Remove IP address (ends after 12 months) of BC-AAAAAA',
      })
    );
    const submit = screen.getByRole('button', { name: 'Remove entry' });
    await user.type(screen.getByLabelText('Reason'), 'a shared office');
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText('Authenticator code'), '123456');
    await user.click(submit);

    expect(await screen.findByTestId('action-notice')).toHaveTextContent(
      'Entry removed'
    );
    expect(JSON.parse(sent(url)[0]![1].body as string)).toEqual({
      reason: 'a shared office',
    });
    expect(sent(url)[0]![1].headers).toMatchObject({
      'X-UserBan-Step-Up': 'proof-token',
    });
    expect(loads(BLOCKS_URL)).toHaveLength(2);
  });

  it('says when there is nothing', async () => {
    blocks = { ...blockList, cases: [], total: 0 };
    render(<BlockedEntries query={{ page: 1 }} />);

    expect(
      await screen.findByText('Nothing is blocked here.')
    ).toBeInTheDocument();
  });
});

describe('the page', () => {
  it.each([
    ['signups', 'Blocked signups', SIGNUPS_URL],
    ['blocklist', 'Block list', BLOCKS_URL],
  ])('shows ?tab=%s', async (tab, name, url) => {
    render(
      await AdminUserBanPage({
        searchParams: Promise.resolve({ tab, q: 'ab' }),
      })
    );

    const tabs = screen.getByRole('navigation', { name: 'Case lists' });
    expect(within(tabs).getByRole('link', { name })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(await screen.findByDisplayValue('ab')).toBeInTheDocument();
    expect(mockFetch.mock.calls[0]![0]).toBe(`${url}?page=1&q=ab`);
    expect(
      mockFetch.mock.calls.filter(([called]) =>
        String(called).includes('/cases')
      )
    ).toEqual([]);
  });
});
