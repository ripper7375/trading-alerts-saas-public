/**
 * UB-4c: what /account-suspended shows. Without a ticket, today's text and a way to prove the
 * account again; with one, the state of the case (order UB-4 §5.1) and the appeal or the note.
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('next/link', () => {
  return function MockLink({
    children,
    href,
  }: {
    children: React.ReactNode;
    href: string;
  }) {
    return <a href={href}>{children}</a>;
  };
});

import { AccountSuspendedCard } from '@/components/auth/account-suspended-card';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

import {
  TURNSTILE_TEST_SITE_KEY,
  installFakeTurnstile,
  setTurnstileSiteKey,
  uninstallFakeTurnstile,
} from '../../helpers/fake-turnstile';

const BODY =
  'Your account has been suspended. Please contact the administrator.';
const REASON =
  'We suspended this account because of activity that may break our terms or put the service at risk.';
const SUPPORT_MAIL =
  'mailto:support@davintrade.app?subject=Account%20suspension%20appeal';
const WORDS = 'These are the words of my appeal, at least twenty.';

const CASE = {
  ref: 'BC-ABC123',
  bannedAt: '2026-12-01T00:00:00.000Z',
  state: 'none',
  appealAllowed: true,
  addendumAllowed: false,
  codeRequired: false,
};

const originalFetch = global.fetch;
const mockFetch = jest.fn();

function answer(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** The status answers, then whatever the send answers. */
function serve(
  status: () => Response,
  send: () => Response = () => answer(200, { appeal: CASE })
): void {
  mockFetch.mockImplementation(async (url: string, init?: RequestInit) =>
    init?.method === 'POST' ? send() : status()
  );
}

const caseIs = (overrides: Record<string, unknown> = {}): (() => Response) => {
  return () => answer(200, { appeal: { ...CASE, ...overrides } });
};

function sent(): Array<{ url: string; body: Record<string, unknown> }> {
  return mockFetch.mock.calls
    .filter((call) => (call[1] as RequestInit | undefined)?.method === 'POST')
    .map((call) => ({
      url: call[0] as string,
      body: JSON.parse((call[1] as RequestInit).body as string),
    }));
}

function renderCard(): void {
  render(
    <LocaleProvider>
      <AccountSuspendedCard />
    </LocaleProvider>
  );
}

function write(text: string, label = 'Your appeal'): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
}

beforeEach(() => {
  localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify(defaultPreferences));
  sessionStorage.clear();
  mockFetch.mockReset();
  global.fetch = mockFetch as unknown as typeof fetch;
});

afterAll(() => {
  global.fetch = originalFetch;
});

describe('without a ticket', () => {
  it('shows today’s text and sends the person to sign in to appeal', async () => {
    serve(() => answer(200, { appeal: null }));
    renderCard();

    expect(screen.getByText(BODY)).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'Appeal this decision' })
    ).toHaveAttribute('href', '/login');
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/account/ban/status',
      expect.objectContaining({ cache: 'no-store' })
    );
  });

  it.each([
    ['appeals are unavailable', () => answer(503, { error: 'x' })],
    ['the answer is not readable', () => answer(200, 'nonsense')],
  ])('falls back to the support e-mail when %s', async (_name, status) => {
    serve(status);
    renderCard();

    expect(
      await screen.findByRole('link', { name: 'Appeal this decision' })
    ).toHaveAttribute('href', SUPPORT_MAIL);
  });

  it('falls back to the support e-mail when the request fails', async () => {
    mockFetch.mockRejectedValue(new TypeError('offline'));
    renderCard();

    expect(
      await screen.findByRole('link', { name: 'Appeal this decision' })
    ).toHaveAttribute('href', SUPPORT_MAIL);
  });
});

describe('with a ticket', () => {
  it('shows the reason, the reference, the date and the form', async () => {
    serve(caseIs());
    renderCard();

    expect(await screen.findByText(REASON)).toBeInTheDocument();
    expect(screen.getByText('BC-ABC123')).toBeInTheDocument();
    expect(screen.getByText(/2026/)).toBeInTheDocument();
    expect(screen.getByLabelText('Your appeal')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Authenticator code/)).toBeNull();
    expect(
      screen.queryByRole('link', { name: 'Appeal this decision' })
    ).toBeNull();
    expect(screen.queryByText(BODY)).toBeNull();
  });

  it('asks for the authenticator code when the account has two-factor', async () => {
    serve(caseIs({ codeRequired: true }), () =>
      answer(200, { appeal: { ...CASE, state: 'under_review' } })
    );
    renderCard();

    const code = await screen.findByLabelText('Authenticator code (6 digits)');
    expect(
      screen.getByText(
        'Each code works once. If you have just used one, wait for the next.'
      )
    ).toBeInTheDocument();
    write(WORDS);
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send appeal' }));

    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]?.body).toMatchObject({ code: '123456' });
  });

  it('refuses words that are too short before anything is sent', async () => {
    serve(caseIs());
    renderCard();

    await screen.findByLabelText('Your appeal');
    write('too short');
    fireEvent.click(screen.getByRole('button', { name: 'Send appeal' }));

    expect(
      await screen.findByText('Write between 20 and 2,000 characters.')
    ).toBeInTheDocument();
    expect(sent()).toEqual([]);
  });

  it('sends the words with the language, an empty canary field, and shows it is under review', async () => {
    serve(caseIs(), () =>
      answer(200, { appeal: { ...CASE, state: 'under_review' } })
    );
    renderCard();

    await screen.findByLabelText('Your appeal');
    write(WORDS);
    fireEvent.click(screen.getByRole('button', { name: 'Send appeal' }));

    expect(
      await screen.findByText(
        'Your appeal is under review. We will write to you by e-mail.'
      )
    ).toBeInTheDocument();
    expect(sent()).toEqual([
      {
        url: '/api/account/ban/appeal',
        body: {
          kind: 'appeal',
          message: WORDS,
          locale: 'en-US',
          website: '',
        },
      },
    ]);
  });

  it('hides the canary field from people and assistive technology', async () => {
    serve(caseIs());
    renderCard();

    await screen.findByLabelText('Your appeal');
    const canary = document.querySelector<HTMLInputElement>(
      'input[name="website"]'
    );
    expect(canary).not.toBeNull();
    expect(canary?.tabIndex).toBe(-1);
    expect(canary?.getAttribute('autocomplete')).toBe('off');
    expect(canary?.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('offers one note while the appeal waits, and says it was added', async () => {
    serve(
      caseIs({
        state: 'under_review',
        appealAllowed: false,
        addendumAllowed: true,
      }),
      () =>
        answer(200, {
          appeal: {
            ...CASE,
            state: 'under_review',
            appealAllowed: false,
            addendumAllowed: false,
          },
        })
    );
    renderCard();

    const label = 'Add a note (once, within 24 hours)';
    await screen.findByLabelText(label);
    expect(screen.queryByLabelText('Your appeal')).toBeNull();
    write(WORDS, label);
    fireEvent.click(screen.getByRole('button', { name: 'Send note' }));

    expect(
      await screen.findByText('Your note has been added.')
    ).toBeInTheDocument();
    expect(sent()[0]?.body).toEqual({
      kind: 'addendum',
      message: WORDS,
      website: '',
    });
    expect(screen.queryByLabelText(label)).toBeNull();
  });

  it.each([
    [
      'under_review',
      'Your appeal is under review. We will write to you by e-mail.',
    ],
    [
      'kept',
      'We reviewed your appeal. The suspension stays. Questions: support@davintrade.app',
    ],
  ])('shows %s without a form', async (state, text) => {
    serve(caseIs({ state, appealAllowed: false }));
    renderCard();

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Account Suspended' })
    ).toBeInTheDocument();
  });

  it.each([
    [
      'restored',
      'Access restored',
      'Your access has been restored. Please sign in again.',
    ],
    [
      'closed',
      'Account closed',
      'This account has been permanently closed. If you believe this is a mistake, write to support@davintrade.app.',
    ],
  ])('shows %s with its own heading', async (state, heading, text) => {
    serve(caseIs({ state, appealAllowed: false }));
    renderCard();

    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(REASON)).toBeNull();
  });
});

describe('when a send is refused', () => {
  async function refused(status: number, error: string): Promise<void> {
    serve(caseIs(), () => answer(status, { error }));
    renderCard();
    await screen.findByLabelText('Your appeal');
    write(WORDS);
    fireEvent.click(screen.getByRole('button', { name: 'Send appeal' }));
  }

  it.each([
    [
      400,
      'CODE_REQUIRED',
      'Enter the 6-digit code from your authenticator app.',
    ],
    [
      400,
      'CODE_INVALID',
      'That code did not work. Wait for a new code and try again.',
    ],
    [400, 'MESSAGE_INVALID', 'Write between 20 and 2,000 characters.'],
    [429, 'APPEAL_RATE_LIMITED', 'Too many attempts. Please try again later.'],
    [
      503,
      'APPEAL_UNAVAILABLE',
      'Appeals are not available right now. Please write to support@davintrade.app.',
    ],
    [400, 'TURNSTILE_FAILED', 'Security check failed. Please try again.'],
    [
      400,
      'REQUEST_REJECTED',
      'Your message could not be sent. Please try again or write to support@davintrade.app.',
    ],
  ])('says why: %d %s', async (status, error, text) => {
    await refused(status, error);

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    // The words stay, so nothing has to be typed twice.
    expect(screen.getByLabelText('Your appeal')).toHaveValue(WORDS);
  });

  it('asks the person to sign in again when the ticket has ended', async () => {
    serve(caseIs(), () => answer(400, { error: 'APPEAL_INVALID' }));
    let calls = 0;
    mockFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return answer(400, { error: 'APPEAL_INVALID' });
      }
      calls += 1;
      return calls === 1
        ? answer(200, { appeal: CASE })
        : answer(200, { appeal: null });
    });
    renderCard();
    await screen.findByLabelText('Your appeal');
    write(WORDS);
    fireEvent.click(screen.getByRole('button', { name: 'Send appeal' }));

    expect(
      await screen.findByRole('link', { name: 'Appeal this decision' })
    ).toHaveAttribute('href', '/login');
  });

  it('shows the appeal that was already sent', async () => {
    let calls = 0;
    mockFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return answer(409, { error: 'APPEAL_ALREADY_FILED' });
      }
      calls += 1;
      return answer(200, {
        appeal:
          calls === 1
            ? CASE
            : { ...CASE, state: 'under_review', appealAllowed: false },
      });
    });
    renderCard();
    await screen.findByLabelText('Your appeal');
    write(WORDS);
    fireEvent.click(screen.getByRole('button', { name: 'Send appeal' }));

    expect(
      await screen.findByText(
        'Your appeal is under review. We will write to you by e-mail.'
      )
    ).toBeInTheDocument();
    // The screen says what is true; "could not be sent" would not be.
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('with Turnstile on', () => {
  const savedKey = process.env['NEXT_PUBLIC_TURNSTILE_SITE_KEY'];

  beforeEach(() => {
    setTurnstileSiteKey(TURNSTILE_TEST_SITE_KEY);
  });

  afterEach(() => {
    uninstallFakeTurnstile();
    setTurnstileSiteKey(savedKey);
  });

  it('waits for the check, sends its token and starts a new one', async () => {
    uninstallFakeTurnstile();
    const fake = installFakeTurnstile();
    serve(caseIs(), () => answer(429, { error: 'APPEAL_RATE_LIMITED' }));
    renderCard();
    await screen.findByLabelText('Your appeal');
    write(WORDS);
    const button = screen.getByRole('button', { name: 'Send appeal' });
    expect(button).toBeDisabled();

    fake.solve('token-1');
    expect(button).toBeEnabled();
    fireEvent.click(button);

    await screen.findByRole('alert');
    expect(sent()[0]?.body).toMatchObject({ turnstileToken: 'token-1' });
    expect(fake.live()).toHaveLength(1);
    expect(fake.widgets).toHaveLength(2);
  });
});
