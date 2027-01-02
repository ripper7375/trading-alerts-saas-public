/**
 * The Settings tab of the User Ban console (order UB-3, section 5.4): the kill switch, the
 * read-only mode, the terminate policy and the user-id allow-list. A change sends only what changed,
 * after a fresh authenticator code. Stored text is hostile by construction: it renders as text.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AdminUserBanPage from '@/app/admin/user-ban/page';
import { BanSettingsPanel } from '@/components/admin/user-ban/settings-panel';
import type { BanSettings } from '@/lib/admin/user-ban/types';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({ formatDateTime: (value: string) => `@${value}` }),
  useOptionalTranslation: () => (_key: string, fallback?: string) =>
    fallback ?? _key,
  Translated: ({ fallback }: { fallback: string }) => fallback,
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/lib/auth/session', () => ({
  requireAdminPage: jest.fn(async () => undefined),
}));

const SETTINGS_URL = '/api/admin/user-ban/settings';
const SWITCH_URL = '/api/admin/user-ban/kill-switch';
const STEP_UP_URL = '/api/admin/user-ban/step-up';

const mockFetch = jest.fn();

function respond(body: unknown, status = 200): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);
}

const HOSTILE = '<img src=x onerror=alert(1)>';
const later = new Date(Date.now() + 5 * 86_400_000).toISOString();
const earlier = new Date(Date.now() - 86_400_000).toISOString();

function settings(overrides: Partial<BanSettings> = {}): BanSettings {
  return {
    mode: { value: 'off', source: 'default' },
    identityCapture: { value: false, source: 'default' },
    signupGuard: { value: 'off', source: 'default' },
    decoyPaths: { value: [], source: 'default' },
    requiredApprovals: { value: 1, source: 'default' },
    allowedAdminIds: { value: [], source: 'default' },
    undoHours: { value: 24, source: 'default' },
    renewalAlertHours: { value: 72, source: 'default' },
    billingOnTerminate: {
      value: 'cancel_after_undo_window',
      source: 'default',
    },
    allowlist: { entries: [], otherEntries: 0, source: 'default' },
    admins: [
      {
        id: 'admin-1',
        email: 'ada@example.com',
        name: 'Ada',
        twoFactorEnabled: true,
      },
      {
        id: 'admin-2',
        email: 'bob@example.com',
        name: 'Bob',
        twoFactorEnabled: false,
      },
    ],
    currentAdminId: 'admin-1',
    version: null,
    ...overrides,
  };
}

let current: BanSettings;
let killSwitch: () => Promise<Response>;
let writes: Record<string, () => Promise<Response>>;

beforeEach(() => {
  jest.clearAllMocks();
  current = settings();
  killSwitch = () => respond({ state: 'off' });
  writes = {
    [STEP_UP_URL]: () => respond({ stepUpToken: 'proof-token' }),
    [SETTINGS_URL]: () => respond({ changed: ['x'], version: 'v2' }),
    [SWITCH_URL]: () => respond({ state: 'on' }),
  };
  mockFetch.mockImplementation((url: string, init?: RequestInit) => {
    if (init?.method) return writes[url]!();
    if (url === SWITCH_URL) return killSwitch();
    return respond(current);
  });
  global.fetch = mockFetch;
});

const sent = (url: string) =>
  mockFetch.mock.calls.filter(([to, init]) => to === url && init?.method);

async function open(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<BanSettingsPanel />);
  await screen.findByText('Detection mode');
  await screen.findByText(/Kill switch is/);
  return user;
}

async function confirm(
  user: ReturnType<typeof userEvent.setup>,
  button: string,
  reason?: string
): Promise<void> {
  const dialog = await screen.findByRole('dialog');
  if (reason) await user.type(within(dialog).getByLabelText('Reason'), reason);
  await user.type(
    within(dialog).getByLabelText('Authenticator code'),
    '123456'
  );
  await user.click(within(dialog).getByRole('button', { name: button }));
}

describe('the Settings tab', () => {
  it('shows the values in force and what the kill switch does not do', async () => {
    await open();

    expect(
      screen.getByRole('combobox', { name: 'Detection mode' })
    ).toHaveValue('off');
    expect(
      screen.getByText(
        'Takes effect with detection (UB-6). It does not stop manual bans or lift existing bans.'
      )
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Approvals needed')).toHaveValue('1');
    expect(screen.getByLabelText('Undo window (hours)')).toHaveValue(24);
    expect(screen.getByText('Kill switch is off.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('warns that two approvals are ignored while fewer than two administrators can approve', async () => {
    const user = await open();
    const warning = /the rule is ignored/;
    expect(screen.queryByText(warning)).toBeNull();

    await user.selectOptions(screen.getByLabelText('Approvals needed'), '2');

    // Bob has no second factor, so only Ada could approve.
    expect(screen.getByText(warning)).toBeInTheDocument();
  });

  it('says when a stored value is invalid, and a save replaces it', async () => {
    current = settings({ undoHours: { value: 24, source: 'invalid' } });
    const user = await open();

    expect(screen.getByText(/The stored value is invalid/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'replace the bad row');

    await screen.findByText('Settings saved.');
    expect(JSON.parse(sent(SETTINGS_URL)[0]![1].body as string)).toMatchObject({
      undoHours: 24,
    });
  });

  it('sends only what changed, after a fresh authenticator code', async () => {
    current = settings({ version: 'v1' });
    const user = await open();

    const hours = screen.getByLabelText('Undo window (hours)');
    await user.clear(hours);
    await user.type(hours, '48');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'longer undo window');

    await screen.findByText('Settings saved.');
    expect(sent(STEP_UP_URL)).toHaveLength(1);
    const [, init] = sent(SETTINGS_URL)[0]!;
    expect(init.method).toBe('PUT');
    expect(init.headers).toMatchObject({
      'X-UserBan-Step-Up': 'proof-token',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      undoHours: 48,
      reason: 'longer undo window',
      expectedVersion: 'v1',
    });
    // and reads the values again
    await waitFor(() =>
      expect(
        mockFetch.mock.calls.filter(
          ([to, i]) => to === SETTINGS_URL && !i?.method
        )
      ).toHaveLength(2)
    );
  });

  it('offers only off and shadow, and sends the choice (UB-6a)', async () => {
    const user = await open();
    const select = screen.getByRole('combobox', { name: 'Detection mode' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.getAttribute('value'))
    ).toEqual(['off', 'shadow']);

    await user.selectOptions(select, 'shadow');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'start recording');

    await screen.findByText('Settings saved.');
    expect(JSON.parse(sent(SETTINGS_URL)[0]![1].body as string)).toEqual({
      mode: 'shadow',
      reason: 'start recording',
      expectedVersion: null,
    });
  });

  it('shows a stored enforcing mode without sending it back', async () => {
    current = settings({ mode: { value: 'enforce', source: 'stored' } });
    await open();

    const select = screen.getByRole('combobox', { name: 'Detection mode' });
    expect(select).toHaveValue('enforce');
    expect(
      within(select).getByRole('option', { name: /enforce/ })
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('switches the sign-in record on as one change (UB-5a)', async () => {
    const user = await open();
    const box = screen.getByRole('checkbox', {
      name: 'Record the browser used at sign-up and sign-in',
    });
    expect(box).not.toBeChecked();

    await user.click(box);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'text is published');

    await screen.findByText('Settings saved.');
    expect(JSON.parse(sent(SETTINGS_URL)[0]![1].body as string)).toEqual({
      identityCapture: true,
      reason: 'text is published',
      expectedVersion: null,
    });
  });

  it('sets the sign-up guard as one change (UB-5b)', async () => {
    const user = await open();
    const select = screen.getByRole('combobox', { name: 'Sign-up guard' });
    expect(select).toHaveValue('off');

    await user.selectOptions(select, 'shadow');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'trial run first');

    await screen.findByText('Settings saved.');
    expect(JSON.parse(sent(SETTINGS_URL)[0]![1].body as string)).toEqual({
      signupGuard: 'shadow',
      reason: 'trial run first',
      expectedVersion: null,
    });
  });

  it('sends the decoy list one path a line (UB-7d1)', async () => {
    current = settings({
      decoyPaths: { value: ['/api/old-export'], source: 'stored' },
    });
    const user = await open();
    const box = screen.getByRole('textbox', { name: 'Decoy paths' });
    expect(box).toHaveValue('/api/old-export');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();

    await user.type(box, '{Enter}  /api/backup  {Enter}{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'add a second decoy');

    await screen.findByText('Settings saved.');
    expect(JSON.parse(sent(SETTINGS_URL)[0]![1].body as string)).toEqual({
      decoyPaths: ['/api/old-export', '/api/backup'],
      reason: 'add a second decoy',
      expectedVersion: null,
    });
  });

  it('keeps the administrators ticked as the list to send', async () => {
    const user = await open();

    await user.click(screen.getByRole('checkbox', { name: /ada@example.com/ }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'limit who terminates');

    await screen.findByText('Settings saved.');
    expect(
      JSON.parse(sent(SETTINGS_URL)[0]![1].body as string).allowedAdminIds
    ).toEqual(['admin-1']);
  });

  it('adds and removes allow-list entries and drops expired ones', async () => {
    current = settings({
      allowlist: {
        source: 'stored',
        otherEntries: 1,
        entries: [
          {
            userId: 'user-old',
            email: 'old@example.com',
            reason: HOSTILE,
            expiresAt: earlier,
            expired: true,
          },
          {
            userId: 'user-keep',
            email: null,
            reason: 'pentest',
            expiresAt: later,
            expired: false,
          },
        ],
      },
    });
    const user = await open();
    expect(document.body.querySelector('img')).toBeNull();
    expect(screen.getByText(HOSTILE)).toBeInTheDocument();
    expect(screen.getByText('No such account')).toBeInTheDocument();
    expect(screen.getByText(/1 other entry/)).toBeInTheDocument();

    await user.type(screen.getByLabelText('User id'), 'user-new');
    await user.type(screen.getByLabelText('Why exempt'), 'load test');
    await user.clear(screen.getByLabelText('Days'));
    await user.type(screen.getByLabelText('Days'), '3');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'pentest window');

    await screen.findByText('Settings saved.');
    const { allowlist } = JSON.parse(
      sent(SETTINGS_URL)[0]![1].body as string
    ) as { allowlist: Array<{ userId: string; expiresAt: string }> };
    expect(allowlist.map((entry) => entry.userId)).toEqual([
      'user-keep',
      'user-new',
    ]);
    const lasts = new Date(allowlist[1]!.expiresAt).getTime() - Date.now();
    expect(lasts).toBeGreaterThan(2 * 86_400_000);
    expect(lasts).toBeLessThanOrEqual(3 * 86_400_000);
  });

  it('keeps the account name when a listed id is added again', async () => {
    current = settings({
      allowlist: {
        source: 'stored',
        otherEntries: 0,
        entries: [
          {
            userId: 'user-1',
            email: 'u@example.com',
            reason: 'pentest',
            expiresAt: later,
            expired: false,
          },
        ],
      },
    });
    const user = await open();

    await user.type(screen.getByLabelText('User id'), 'user-1');
    await user.type(screen.getByLabelText('Why exempt'), 'longer window');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    expect(screen.getByText('u@example.com')).toBeInTheDocument();
    expect(screen.queryByText('No such account')).toBeNull();
  });

  it('removing an entry is a change to save', async () => {
    current = settings({
      allowlist: {
        source: 'stored',
        otherEntries: 0,
        entries: [
          {
            userId: 'user-1',
            email: 'u@example.com',
            reason: 'pentest',
            expiresAt: later,
            expired: false,
          },
        ],
      },
    });
    const user = await open();

    await user.click(
      screen.getByRole('button', { name: 'Remove u@example.com' })
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'window over');

    await screen.findByText('Settings saved.');
    expect(
      JSON.parse(sent(SETTINGS_URL)[0]![1].body as string).allowlist
    ).toEqual([]);
  });

  it('shows a refusal in words and saves nothing twice', async () => {
    writes[SETTINGS_URL] = () =>
      respond({ error: 'x', code: 'ADMIN_LIST_WITHOUT_SELF' }, 400);
    const user = await open();

    await user.click(screen.getByRole('checkbox', { name: /bob@example.com/ }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'limit who terminates');

    expect(
      await screen.findByText('The list of administrators must include you.')
    ).toBeInTheDocument();
    expect(sent(SETTINGS_URL)).toHaveLength(1);
  });

  it('reloads when the settings changed since they were read', async () => {
    writes[SETTINGS_URL] = () =>
      respond({ error: 'x', code: 'SETTINGS_STALE' }, 409);
    const user = await open();

    await user.selectOptions(screen.getByLabelText('Approvals needed'), '2');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'two people');

    expect(
      await screen.findByText(/changed since they were loaded/)
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByLabelText('Approvals needed')).toHaveValue('1')
    );
  });

  it('turns the kill switch on after a fresh authenticator code', async () => {
    const user = await open();
    killSwitch = () => respond({ state: 'on' });

    await user.click(screen.getByRole('button', { name: 'Turn on' }));
    await confirm(user, 'Turn the kill switch on');

    await screen.findByText('Kill switch is on.');
    const [, init] = sent(SWITCH_URL)[0]!;
    expect(init.headers).toMatchObject({
      'X-UserBan-Step-Up': 'proof-token',
    });
    expect(JSON.parse(init.body as string)).toEqual({ on: true });
    expect(
      screen.getByRole('button', { name: 'Turn off' })
    ).toBeInTheDocument();
  });

  it('shows the state as unknown when Redis does not answer', async () => {
    killSwitch = () =>
      respond({ state: 'unknown', code: 'KILL_SWITCH_UNAVAILABLE' }, 503);

    await open();

    expect(screen.getByText('Kill switch is unknown.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeDisabled();
  });

  it('says when the settings could not be loaded', async () => {
    mockFetch.mockImplementation(() => respond({ error: 'no' }, 500));

    render(<BanSettingsPanel />);

    expect(
      await screen.findByText('The settings could not be loaded.')
    ).toBeInTheDocument();
  });
});

describe('the page', () => {
  it('has a Settings tab, shown for ?tab=settings', async () => {
    render(
      await AdminUserBanPage({
        searchParams: Promise.resolve({ tab: 'settings' }),
      })
    );

    await screen.findByText('Detection mode');
    const tabs = screen.getByRole('navigation', { name: 'Case lists' });
    expect(
      within(tabs).getByRole('link', { name: 'Settings' })
    ).toHaveAttribute('aria-current', 'page');
    expect(
      mockFetch.mock.calls.filter(([url]) => String(url).includes('/cases'))
    ).toEqual([]);
  });
});

describe('billing settings (order UB-3e)', () => {
  it('changes the renewal alert and switches the automatic cancel off', async () => {
    const user = await open();

    const hours = screen.getByLabelText('Alert before a renewal (hours)');
    await user.clear(hours);
    await user.type(hours, '48');
    await user.selectOptions(
      screen.getByLabelText('Subscription of a terminated account'),
      'flag_only'
    );
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await confirm(user, 'Save settings', 'cancel by hand for now');

    await screen.findByText('Settings saved.');
    expect(JSON.parse(sent(SETTINGS_URL)[0]![1].body as string)).toMatchObject({
      renewalAlertHours: 48,
      billingOnTerminate: 'flag_only',
    });
  });
});
