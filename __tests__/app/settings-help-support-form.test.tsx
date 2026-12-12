/**
 * Help & Support (/settings/help): the two "Email Support" entries lead to the
 * message form, and the form delivers to support@davintrade.app through the
 * server (a `mailto:` link opened nothing on devices without a mail app).
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));
jest.mock('@/components/ui/select', () => {
  const React = require('react');
  const Ctx = React.createContext((_value: string) => undefined);
  return {
    Select: ({
      onValueChange,
      children,
    }: {
      onValueChange: (value: string) => void;
      children: React.ReactNode;
    }) => (
      <Ctx.Provider value={onValueChange}>
        <div>{children}</div>
      </Ctx.Provider>
    ),
    SelectTrigger: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    SelectValue: ({ placeholder }: { placeholder?: string }) => (
      <span>{placeholder}</span>
    ),
    SelectContent: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
    SelectItem: ({
      value,
      children,
    }: {
      value: string;
      children: React.ReactNode;
    }) => {
      const choose = React.useContext(Ctx);
      return (
        <button type="button" onClick={() => choose(value)}>
          {children}
        </button>
      );
    },
  };
});

import HelpPage from '@/app/settings/help/page';

const mockFetch = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  global.fetch = mockFetch;
});

function fillAndSend(message: string): void {
  fireEvent.click(screen.getByText('Billing & Invoice Query'));
  fireEvent.change(
    screen.getByPlaceholderText('Describe your issue or question in detail...'),
    { target: { value: message } }
  );
  fireEvent.click(screen.getByRole('button', { name: 'Send via Email' }));
}

describe('the Email Support entries', () => {
  it('lead to the message form, not to a mail app', () => {
    const { container } = render(<HelpPage />);

    expect(screen.getByRole('link', { name: 'Email Support' })).toHaveAttribute(
      'href',
      '#contact-support'
    );
    expect(screen.getByText('24/7 Email Support').closest('a')).toHaveAttribute(
      'href',
      '#contact-support'
    );
    expect(container.querySelector('#contact-support')).not.toBeNull();
  });
});

describe('the message form', () => {
  it('sends the category and the message to the server and says it was sent', async () => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
    render(<HelpPage />);

    fillAndSend('I was charged twice.');

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your message has been sent to our support team.'
      )
    );
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('/api/support/contact');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      category: 'Billing Payment Issue',
      message: 'I was charged twice.',
    });
  });

  it('says so, and keeps what was typed, when the message could not be sent', async () => {
    mockFetch.mockResolvedValue({ ok: false, json: async () => ({}) });
    render(<HelpPage />);

    fillAndSend('I was charged twice.');

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'We could not send your message.'
      )
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'support@davintrade.app'
    );
    expect(
      screen.getByPlaceholderText(
        'Describe your issue or question in detail...'
      )
    ).toHaveValue('I was charged twice.');
  });

  it('does not send without a category and a message', () => {
    render(<HelpPage />);
    expect(
      screen.getByRole('button', { name: 'Send via Email' })
    ).toBeDisabled();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
