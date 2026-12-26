/**
 * The User Ban console (order UB-3, section 5.2): the queue, a case, the nav badge and the two
 * pages' guard. Stored text is hostile by construction: it must render as text.
 */

import fs from 'fs';
import path from 'path';

import { act, render, screen, waitFor, within } from '@testing-library/react';

import { BanCaseDetailView } from '@/components/admin/user-ban/case-detail';
import { BanCaseQueue } from '@/components/admin/user-ban/case-queue';
import {
  UserBanNavBadge,
  BADGE_POLL_MS,
} from '@/components/admin/user-ban/nav-badge';
import type { BanCaseDetail, BanCaseRow } from '@/lib/admin/user-ban/types';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    formatDateTime: (value: string) => `@${value}`,
  }),
  useOptionalTranslation: () => (_key: string, fallback?: string) =>
    fallback ?? _key,
}));

const mockFetch = jest.fn();

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);
}

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = mockFetch;
});

const HOSTILE = '<img src=x onerror=alert(1)> <script>alert(2)</script>';

const row: BanCaseRow = {
  ref: 'BC-ABC123',
  status: 'OPEN',
  maskedEmail: 'a***@example.com',
  types: ['PRO', 'AFFILIATE'],
  bannedAt: '2026-12-25T10:04:00.000Z',
  summary: HOSTILE,
  score: 0,
  seen: false,
  terminationRequested: false,
  undoUntil: null,
};

const list = (cases: BanCaseRow[]) => ({
  cases,
  total: cases.length,
  page: 1,
  pageSize: 25,
  totalPages: 1,
});

function detail(overrides: Partial<BanCaseDetail> = {}): BanCaseDetail {
  return {
    case: {
      ref: 'BC-ABC123',
      status: 'OPEN',
      trigger: 'MANUAL_ADMIN',
      mode: 'manual',
      ruleIds: [],
      score: 0,
      summary: HOSTILE,
      accountTakeoverHint: false,
      bannedAt: '2026-12-25T10:04:00.000Z',
      bannedBy: { id: 'admin-1', name: 'Ada', email: 'ada@example.com' },
      seenAt: null,
      resolution: null,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
      undoUntil: null,
      probationUntil: null,
      terminationRequestedBy: null,
      terminationRequestedAt: null,
      version: 3,
    },
    user: {
      id: 'user-1',
      name: HOSTILE,
      email: 'alice@example.com',
      tier: 'PRO',
      role: 'USER',
      accountStatus: 'BANNED',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    subscription: {
      status: 'ACTIVE',
      planType: 'MONTHLY',
      provider: 'STRIPE',
      renewsAt: '2027-01-10T00:00:00.000Z',
      cancelAtPeriodEnd: false,
      stripeSubscriptionId: 'sub_123',
    },
    affiliate: {
      profileId: 'aff-1',
      status: 'SUSPENDED',
      pendingUsd: 12.4,
      approvedUnpaidUsd: 100,
    },
    reseller: { profileId: 'res-1', status: 'SUSPENDED', partnerHandle: 'TON' },
    deletionRequest: {
      status: 'CONFIRMED',
      requestedAt: '2026-12-24T00:00:00.000Z',
      confirmedAt: '2026-12-24T01:00:00.000Z',
      expiresAt: '2026-12-25T01:00:00.000Z',
    },
    evidence: [],
    audit: [
      {
        id: 'log-1',
        createdAt: '2026-12-25T10:04:00.000Z',
        actorType: 'ADMIN',
        actor: { id: 'admin-1', name: 'Ada', email: 'ada@example.com' },
        action: 'NOTE',
        detail: [`text: ${HOSTILE}`],
      },
    ],
    gate: { state: 'match', shouldBeClosed: true },
    ...overrides,
  };
}

describe('the queue', () => {
  it('lists cases from the GET with the masked e-mail and hostile text as text', async () => {
    mockFetch.mockImplementation(() => respond(list([row])));
    const { container } = render(
      <BanCaseQueue query={{ tab: 'review', page: 1 }} />
    );

    const link = await screen.findByRole('link', { name: 'BC-ABC123' });
    expect(link).toHaveAttribute('href', '/admin/user-ban/BC-ABC123');
    expect(screen.getByText('a***@example.com')).toBeInTheDocument();
    expect(screen.getByText(HOSTILE)).toBeInTheDocument();
    expect(container.querySelector('img, script')).toBeNull();
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/admin/user-ban/cases?tab=review&page=1',
      expect.objectContaining({ cache: 'no-store' })
    );
    // reading the list marks nothing seen
    expect(mockFetch.mock.calls.every(([, init]) => !init?.method)).toBe(true);
  });

  it('sends the search and type, and links the three tabs', async () => {
    mockFetch.mockImplementation(() => respond(list([])));
    render(
      <BanCaseQueue query={{ tab: 'active', q: 'bob', type: 'PRO', page: 2 }} />
    );

    await screen.findByText('No cases here.');
    expect(mockFetch.mock.calls[0]![0]).toBe(
      '/api/admin/user-ban/cases?tab=active&page=2&q=bob&type=PRO'
    );
    const tabs = screen.getByRole('navigation', { name: 'Case lists' });
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href'))
    ).toEqual([
      '/admin/user-ban?tab=review',
      '/admin/user-ban?tab=active',
      '/admin/user-ban?tab=terminated',
    ]);
  });

  it('says when the list could not be loaded', async () => {
    mockFetch.mockImplementation(() => respond({ error: 'no' }, 500));
    render(<BanCaseQueue query={{ tab: 'review', page: 1 }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The cases could not be loaded'
    );
  });
});

describe('a case', () => {
  function serve(body: BanCaseDetail) {
    mockFetch.mockImplementation((url: string) =>
      url.endsWith('/seen') ? respond({}) : respond(body)
    );
  }

  const seenCalls = () =>
    mockFetch.mock.calls.filter(([url]) => String(url).endsWith('/seen'));

  it('shows the account, its money records, the audit trail and the version', async () => {
    serve(detail());
    const { container } = render(<BanCaseDetailView caseRef="BC-ABC123" />);

    expect(await screen.findByText('alice@example.com')).toBeInTheDocument();
    expect(screen.getByText('sub_123')).toBeInTheDocument();
    expect(screen.getByText('$12.40')).toBeInTheDocument();
    expect(screen.getByText('$100.00')).toBeInTheDocument();
    expect(screen.getByText(/pending account deletion/i)).toBeInTheDocument();
    expect(screen.getByTestId('case-version')).toHaveTextContent('3');
    expect(
      screen.getByRole('link', { name: /terminate-for-breach/i })
    ).toHaveAttribute('href', '/admin/resellers/res-1');
    expect(screen.getByText(`text: ${HOSTILE}`)).toBeInTheDocument();
    expect(container.querySelector('img, script')).toBeNull();
    expect(screen.queryByTestId('gate-warning')).toBeNull();
    // no action is offered by the read console
    expect(
      screen.queryByRole('button', { name: /unban|terminate/i })
    ).toBeNull();
  });

  it('posts seen once, after the case is loaded and only when it was not seen', async () => {
    serve(detail());
    render(<BanCaseDetailView caseRef="BC-ABC123" />);

    await waitFor(() => expect(seenCalls()).toHaveLength(1));
    expect(seenCalls()[0]).toEqual([
      '/api/admin/user-ban/cases/BC-ABC123/seen',
      { method: 'POST' },
    ]);
    expect(mockFetch.mock.calls[0]![0]).toBe(
      '/api/admin/user-ban/cases/BC-ABC123'
    );
  });

  it('does not post seen for a case already seen', async () => {
    const body = detail();
    body.case.seenAt = '2026-12-25T11:00:00.000Z';
    serve(body);
    render(<BanCaseDetailView caseRef="BC-ABC123" />);
    await screen.findByText('alice@example.com');
    expect(seenCalls()).toHaveLength(0);
  });

  it('warns when Redis and the database disagree', async () => {
    serve(detail({ gate: { state: 'mismatch', shouldBeClosed: true } }));
    render(<BanCaseDetailView caseRef="BC-ABC123" />);
    const warning = await screen.findByTestId('gate-warning');
    expect(warning).toHaveTextContent(/disagree/i);
    expect(warning).toHaveTextContent(/refused/i);
  });

  it('says the gate is unknown when Redis did not answer', async () => {
    serve(detail({ gate: { state: 'unknown', shouldBeClosed: false } }));
    render(<BanCaseDetailView caseRef="BC-ABC123" />);
    expect(await screen.findByTestId('gate-warning')).toHaveTextContent(
      /could not be checked/i
    );
  });

  it('says when there is no such case', async () => {
    mockFetch.mockImplementation(() => respond({ error: 'No such case' }, 404));
    render(<BanCaseDetailView caseRef="BC-ABC123" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('No such case');
    expect(seenCalls()).toHaveLength(0);
  });
});

describe('the nav badge', () => {
  const summary = (unseen: number) => ({
    unseen,
    active: unseen,
    terminated: 0,
    appealsPending: 0,
  });

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const tick = async (ms: number) => {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  };

  it('polls every 30 s, shows the unseen count and toasts only when it rises', async () => {
    let unseen = 1;
    mockFetch.mockImplementation(() => respond(summary(unseen)));
    render(<UserBanNavBadge />);
    await tick(0);

    expect(screen.getByTestId('user-ban-badge')).toHaveTextContent('1');
    expect(screen.queryByText('New ban case')).toBeNull();
    expect(BADGE_POLL_MS).toBe(30_000);

    unseen = 3;
    await tick(BADGE_POLL_MS);
    expect(screen.getByTestId('user-ban-badge')).toHaveTextContent('3');
    expect(screen.getByText('New ban case')).toBeInTheDocument();
  });

  it('goes down and hides at zero, and refreshes at once when a case is opened', async () => {
    let unseen = 1;
    mockFetch.mockImplementation(() => respond(summary(unseen)));
    render(<UserBanNavBadge />);
    await tick(0);

    unseen = 0;
    await act(async () => {
      window.dispatchEvent(new Event('user-ban:changed'));
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.queryByTestId('user-ban-badge')).toBeNull();
    expect(screen.queryByText('New ban case')).toBeNull();
  });

  it('shows nothing when the summary is refused', async () => {
    mockFetch.mockImplementation(() => respond({ error: 'no' }, 403));
    render(<UserBanNavBadge />);
    await tick(BADGE_POLL_MS);
    expect(screen.queryByTestId('user-ban-badge')).toBeNull();
  });
});

describe('the pages and the nav', () => {
  const read = (file: string) =>
    fs.readFileSync(path.join(process.cwd(), file), 'utf8');

  it.each(['app/admin/user-ban/page.tsx', 'app/admin/user-ban/[ref]/page.tsx'])(
    '%s calls requireAdminPage() first and is a server component',
    (page) => {
      const source = read(page);
      expect(source.slice(0, 200)).not.toMatch(/['"]use client['"]/);
      expect(source).toMatch(
        /export default async function \w+\([\s\S]*?\): Promise<React\.ReactElement> \{\s*await requireAdminPage\(\);/
      );
    }
  );

  it('the admin layout links the console and mounts the badge', () => {
    const source = read('app/admin/layout.tsx');
    expect(source).toContain("href: '/admin/user-ban'");
    expect(source).toContain("labelKey: 'nav.admin.user_ban'");
    expect(source).toContain('<UserBanNavBadge />');
  });

  it('every dictionary names the nav item', () => {
    const dir = path.join(process.cwd(), 'lib/i18n/dictionaries');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files).toHaveLength(20);
    for (const file of files) {
      const dictionary = JSON.parse(
        fs.readFileSync(path.join(dir, file), 'utf8')
      ) as Record<string, string>;
      expect([file, dictionary['nav.admin.user_ban']]).toEqual([
        file,
        'User Ban',
      ]);
    }
  });
});
