/**
 * The signed-in customer's payment panel on `/pay/local` (Remittance Agent M4b): the ticket, the
 * account (never when `paymentBlocked`), the new-payee warning and the proof upload.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LocalPayment } from '@/components/remittance/local-payment';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
    language: 'en-US',
    formatDateTime: (value: string | number) =>
      `on ${new Date(value).toISOString()}`,
  }),
}));

const REFERENCE = 'RMT-PH-20270105-ABCD2345';
const STORAGE_KEY = 'davin_remit_order';

const order = (over: Record<string, unknown> = {}) => ({
  reference: REFERENCE,
  status: 'WAITING_PAYMENT',
  countryCode: 'PH',
  currency: 'PHP',
  localAmount: '1477.8',
  uniqueCode: null,
  retailPriceUsd: '20',
  durationDays: 30,
  createdAt: new Date().toISOString(),
  paymentExpiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
  newPayee: true,
  paymentBlocked: false,
  payment: {
    railCode: 'GCASH',
    bankOrWalletName: 'Test Wallet',
    holderName: 'Holder Name',
    accountIdentifier: '09171234567',
    details: null,
  },
  ...over,
});

type Answer = { status?: number; body?: unknown };
let answers: Record<string, Answer>;
const calls: Array<{ url: string; init?: RequestInit }> = [];

beforeEach(() => {
  calls.length = 0;
  window.localStorage.clear();
  answers = {
    'POST /api/remittance/orders': { status: 201, body: order() },
    [`GET /api/remittance/orders/${REFERENCE}`]: { body: order() },
    [`POST /api/remittance/orders/${REFERENCE}/proof-upload-url`]: {
      status: 201,
      body: {
        intentId: 'intent-1',
        uploadUrl: 'https://r2.example.test/put',
        headers: { 'Content-Type': 'image/png', 'If-None-Match': '*' },
        purpose: 'CUSTOMER_PROOF',
      },
    },
    'PUT https://r2.example.test/put': {},
    [`POST /api/remittance/orders/${REFERENCE}/proof`]: {
      body: order({ status: 'UNDER_REVIEW', payment: null }),
    },
    [`POST /api/remittance/orders/${REFERENCE}/late-proof`]: {
      body: order({ status: 'DISPUTED', payment: null }),
    },
  };
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const answer = answers[`${init?.method ?? 'GET'} ${url}`] ?? {
      status: 404,
      body: { code: 'REMITTANCE_ORDER_NOT_FOUND' },
    };
    const status = answer.status ?? 200;
    return {
      ok: status < 300,
      status,
      json: async () => answer.body ?? {},
    };
  }) as unknown as typeof fetch;
});

const panel = () => render(<LocalPayment countryCode="PH" entrySource="FB" />);

const start = async (): Promise<void> => {
  await userEvent.click(
    await screen.findByRole('button', { name: 'Get payment details' })
  );
};

const fillAndSend = async (file: File): Promise<void> => {
  await userEvent.upload(screen.getByLabelText(/Screenshot or PDF/), file);
  await userEvent.type(
    screen.getByLabelText(/Transaction reference/),
    'AB 1234'
  );
  await userEvent.type(
    screen.getByLabelText(/Date and time you paid/),
    '2027-01-05T10:00'
  );
  await userEvent.click(screen.getByRole('checkbox'));
  // jsdom's own validity check does not see user-event's chosen files, so the
  // form is submitted directly.
  fireEvent.submit(
    screen.getByRole('button', { name: 'Send proof' }).closest('form')!
  );
};

const png = () => new File(['pixels'], 'slip.png', { type: 'image/png' });

describe('a payment order', () => {
  it('is opened for the chosen country and shows what to send and where', async () => {
    panel();
    await start();

    expect(await screen.findByText('1,477.80 PHP')).toBeInTheDocument();
    expect(screen.getByText('09171234567')).toBeInTheDocument();
    expect(screen.getByText('Holder Name')).toBeInTheDocument();
    expect(screen.getByText(REFERENCE)).toBeInTheDocument();
    expect(screen.getByText(/new payee/)).toBeInTheDocument();
    expect(screen.getByRole('timer')).toHaveTextContent(/^(19|20):\d\d$/);
    expect(JSON.parse(String(calls[0]!.init!.body))).toEqual({
      countryCode: 'PH',
      entrySource: 'FB',
    });
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(REFERENCE);
  });

  it('says nothing of a new payee to one who has paid this account before', async () => {
    answers['POST /api/remittance/orders'] = {
      body: order({ newPayee: false }),
    };
    panel();
    await start();
    await screen.findByText('09171234567');
    expect(screen.queryByText(/new payee/)).toBeNull();
  });

  it('shows no account and no upload when payment is blocked', async () => {
    answers['POST /api/remittance/orders'] = {
      body: order({ paymentBlocked: true, payment: null }),
    };
    panel();
    await start();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Do not send money'
    );
    expect(screen.queryByText('09171234567')).toBeNull();
    expect(screen.queryByText('Send exactly this amount')).toBeNull();
  });

  it('is found again after the page is closed and opened', async () => {
    window.localStorage.setItem(STORAGE_KEY, REFERENCE);
    panel();
    expect(await screen.findByText('09171234567')).toBeInTheDocument();
  });

  it('is forgotten when it is not this account’s', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'RMT-PH-20270105-ZZZZ9999');
    panel();
    expect(
      await screen.findByRole('button', { name: 'Get payment details' })
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it.each([
    ['LIVE_CARD_SUBSCRIPTION', /already has a PRO plan/],
    ['ORDER_IN_REVIEW', /not finished/],
    ['REMITTANCE_NO_AGENT_AVAILABLE', /not available right now/],
    ['SOMETHING_NEW', /Something went wrong/],
  ])('explains a refusal (%s)', async (code, message) => {
    answers['POST /api/remittance/orders'] = { status: 409, body: { code } };
    panel();
    await start();
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });
});

describe('the proof', () => {
  it('asks for an upload, puts the file there, then hands it in', async () => {
    panel();
    await start();
    await screen.findByText('09171234567');
    await fillAndSend(png());

    expect(await screen.findByText(/It is being checked/)).toBeInTheDocument();
    const [, upload, put, commit] = calls;
    expect(JSON.parse(String(upload!.init!.body))).toEqual({
      contentType: 'image/png',
      byteSize: 6,
    });
    expect(put!.init).toMatchObject({
      method: 'PUT',
      headers: { 'Content-Type': 'image/png', 'If-None-Match': '*' },
    });
    expect(JSON.parse(String(commit!.init!.body))).toEqual({
      intentId: 'intent-1',
      referenceId: 'AB 1234',
      declaredPaidAt: new Date('2027-01-05T10:00').toISOString(),
      consent: true,
    });
  });

  it.each([
    ['a GIF', new File(['x'], 'slip.gif', { type: 'image/gif' })],
    [
      'a file over 5 MB',
      new File([new Uint8Array(5_242_881)], 'slip.png', { type: 'image/png' }),
    ],
  ])('refuses %s before asking for an upload', async (_name, file) => {
    panel();
    await start();
    await screen.findByText('09171234567');
    // `accept` is a hint only: a file of another type can still be chosen.
    const input = screen.getByLabelText(/Screenshot or PDF/);
    input.removeAttribute('accept');
    await fillAndSend(file);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This file cannot be accepted'
    );
    expect(calls).toHaveLength(1);
  });

  it('shows where the order got to when the answer to a proof is lost', async () => {
    answers[`POST /api/remittance/orders/${REFERENCE}/proof`] = {
      status: 504,
      body: { code: 'GATEWAY_TIMEOUT' },
    };
    answers[`GET /api/remittance/orders/${REFERENCE}`] = {
      body: order({ status: 'UNDER_REVIEW', payment: null }),
    };
    panel();
    await start();
    await screen.findByText('09171234567');
    await fillAndSend(png());

    expect(await screen.findByText(/It is being checked/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says when the file did not reach storage', async () => {
    answers['PUT https://r2.example.test/put'] = { status: 403 };
    panel();
    await start();
    await screen.findByText('09171234567');
    await fillAndSend(png());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Choose the file again'
    );
  });

  it('is a late proof once the time has run out, with no account shown', async () => {
    const expired = order({
      status: 'EXPIRED',
      payment: null,
      paymentExpiresAt: new Date(Date.now() - 60_000).toISOString(),
    });
    window.localStorage.setItem(STORAGE_KEY, REFERENCE);
    answers[`GET /api/remittance/orders/${REFERENCE}`] = { body: expired };
    answers[`POST /api/remittance/orders/${REFERENCE}/proof-upload-url`]!.body =
      {
        intentId: 'intent-1',
        uploadUrl: 'https://r2.example.test/put',
        headers: {},
        purpose: 'LATE_PROOF',
      };
    panel();
    expect(
      await screen.findByText(/Do not send money now/)
    ).toBeInTheDocument();
    // The day runs from the payment time, so a deadline is stated, not a duration.
    const until = new Date(
      Date.parse(expired.paymentExpiresAt) + 86_400_000
    ).toISOString();
    expect(
      screen.getByText(new RegExp(`until on ${until}`))
    ).toBeInTheDocument();
    await fillAndSend(png());

    await waitFor(() =>
      expect(calls.at(-1)!.url).toBe(
        `/api/remittance/orders/${REFERENCE}/late-proof`
      )
    );
    expect(
      await screen.findByText(/being reviewed by our team/)
    ).toBeInTheDocument();
  });

  it('offers no upload a day after the time ran out', async () => {
    window.localStorage.setItem(STORAGE_KEY, REFERENCE);
    answers[`GET /api/remittance/orders/${REFERENCE}`] = {
      body: order({
        status: 'EXPIRED',
        payment: null,
        paymentExpiresAt: new Date(Date.now() - 25 * 3_600_000).toISOString(),
      }),
    };
    panel();
    expect(
      await screen.findByRole('button', { name: 'Get payment details' })
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Screenshot or PDF/)).toBeNull();
  });
});
