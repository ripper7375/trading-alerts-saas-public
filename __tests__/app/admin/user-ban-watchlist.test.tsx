/**
 * UB-6a: the Watchlist tab of the User Ban console: who, which rule, how often, when, and whether
 * it is watched or would have been banned. UB-7d1: a row can be answered, and nothing more.
 */

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AdminUserBanPage from '@/app/admin/user-ban/page';
import { Watchlist } from '@/components/admin/user-ban/watchlist';
import type { BanWatchList, BanWatchRow } from '@/lib/admin/user-ban/types';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    formatDateTime: (value: string) => `@${value}`,
  }),
  useOptionalTranslation: () => (_key: string, fallback?: string) =>
    fallback ?? _key,
  Translated: ({ fallback }: { fallback: string }) => fallback,
}));
jest.mock('@/lib/auth/session', () => ({
  requireAdminPage: async () => ({ user: { id: 'admin-1' } }),
}));

const URL = '/api/admin/user-ban/watchlist';
const mockFetch = jest.fn();
let list: BanWatchList;
let status = 200;

const HOSTILE = '<img src=x onerror=alert(1)>';

const row = (over: Partial<BanWatchRow> = {}): BanWatchRow => ({
  userId: 'user-1',
  maskedEmail: 'a***@example.com',
  verdict: 'would_ban',
  score: 220,
  signals: 8,
  rules: ['UB-AUTHZ-001'],
  routes: ['/api/admin/users/[id]'],
  matches: [],
  firstAt: '2026-12-31T10:00:00.000Z',
  lastAt: '2026-12-31T10:05:00.000Z',
  ...over,
});

const listOf = (rows: BanWatchRow[]): BanWatchList => ({
  accounts: rows,
  total: rows.length,
  page: 1,
  pageSize: 25,
  totalPages: 1,
});

beforeEach(() => {
  jest.clearAllMocks();
  status = 200;
  list = listOf([
    row(),
    row({ userId: 'user-2', verdict: 'watch', score: 60 }),
  ]);
  mockFetch.mockImplementation(async () => ({
    ok: status === 200,
    status,
    json: async () => list,
  }));
  global.fetch = mockFetch;
});

describe('Watchlist', () => {
  it('shows who, which rule, how often, when and the verdict', async () => {
    render(<Watchlist query={{ page: 1 }} />);

    const table = await screen.findByRole('table');
    const [first, second] = within(table).getAllByRole('row').slice(1);
    expect(first).toHaveTextContent('a***@example.com');
    expect(first).toHaveTextContent('user-1');
    expect(first).toHaveTextContent('Would ban');
    expect(first).toHaveTextContent('220');
    expect(first).toHaveTextContent('8');
    expect(first).toHaveTextContent('UB-AUTHZ-001');
    expect(first).toHaveTextContent('/api/admin/users/[id]');
    expect(first).toHaveTextContent('@2026-12-31T10:00:00.000Z');
    expect(first).toHaveTextContent('@2026-12-31T10:05:00.000Z');
    expect(second).toHaveTextContent('Watch');
    expect(mockFetch.mock.calls[0]![0]).toBe(`${URL}?page=1`);
    expect(screen.queryByRole('button', { name: /ban|allow/i })).toBeNull();
  });

  it('shows the rule, field and extract of matched input, as text', async () => {
    list = listOf([
      row({
        verdict: 'flagged',
        matches: [
          {
            ruleId: 'UB-INJ-003',
            field: 'body.name',
            matchClass: 'xss.script',
            extract: HOSTILE,
            at: '2026-12-31T10:00:00.000Z',
          },
        ],
      }),
    ]);
    render(<Watchlist query={{ page: 1 }} />);

    const table = await screen.findByRole('table');
    const [first] = within(table).getAllByRole('row').slice(1);
    expect(first).toHaveTextContent('Flagged');
    expect(first).toHaveTextContent('UB-INJ-003');
    expect(first).toHaveTextContent('body.name');
    expect(first).toHaveTextContent('xss.script');
    expect(within(first!).getByText(HOSTILE).tagName).toBe('CODE');
    expect(document.querySelector('img')).toBeNull();
  });

  it('says how often an account tried, next to the rule', async () => {
    list = listOf([
      row({
        verdict: 'flagged',
        rules: ['UB-AUTH-001', 'UB-INJ-001'],
        attempts: { 'UB-AUTH-001': 8 },
      }),
    ]);
    render(<Watchlist query={{ page: 1 }} />);

    const table = await screen.findByRole('table');
    const [first] = within(table).getAllByRole('row').slice(1);
    expect(first).toHaveTextContent('UB-AUTH-001 (8+ tries), UB-INJ-001');
  });

  it('renders stored text as text', async () => {
    list = listOf([row({ routes: [HOSTILE] })]);
    render(<Watchlist query={{ page: 1 }} />);

    expect(await screen.findByText(HOSTILE)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('says when there is nothing, and when it cannot be loaded', async () => {
    list = listOf([]);
    const { unmount } = render(<Watchlist query={{ page: 1 }} />);
    expect(
      await screen.findByText('Nothing on the watchlist.')
    ).toBeInTheDocument();
    unmount();

    status = 500;
    render(<Watchlist query={{ page: 1 }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be loaded'
    );
  });
});

describe('reviewing a row (order UB-7d1)', () => {
  it.each([
    ['Real', 'real', 'Mark as real'],
    ['False positive', 'false_positive', 'Mark as false positive'],
  ])(
    'sends "%s" with the note and the newest time shown',
    async (label, verdict, submit) => {
      const user = userEvent.setup();
      render(<Watchlist query={{ page: 1 }} />);

      await user.click(
        await screen.findByRole('button', { name: `${label}: user-1` })
      );
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('do not paste request content');
      expect(
        within(dialog).getByRole('button', { name: submit })
      ).toBeDisabled();
      await user.type(within(dialog).getByLabelText('Note'), 'looked at it');
      mockFetch.mockImplementationOnce(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ outcome: 'reviewed' }),
      }));
      await user.click(within(dialog).getByRole('button', { name: submit }));

      expect(await screen.findByTestId('action-notice')).toHaveTextContent(
        'Review saved.'
      );
      const [url, init] = mockFetch.mock.calls.find(([, i]) => i?.method)!;
      expect(url).toBe(`${URL}/user-1/review`);
      expect(JSON.parse(init.body)).toEqual({
        verdict,
        note: 'looked at it',
        seenAt: '2026-12-31T10:05:00.000Z',
      });
    }
  );
});

describe('the page', () => {
  it('has a Watchlist tab, shown for ?tab=watchlist', async () => {
    render(
      await AdminUserBanPage({
        searchParams: Promise.resolve({ tab: 'watchlist' }),
      })
    );

    const tabs = screen.getByRole('navigation', { name: 'Case lists' });
    expect(
      within(tabs).getByRole('link', { name: 'Watchlist' })
    ).toHaveAttribute('aria-current', 'page');
    await screen.findByRole('table');
    expect(mockFetch.mock.calls[0]![0]).toBe(`${URL}?page=1`);
  });
});
