/**
 * The buyer's problem cases on `/redeem` (steps 4.5 and 6.5): the appeal date, the payment slip,
 * the appeal, the answer and the DavinTrade code. `fetch` is stubbed. No price is ever shown.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (_key: string, fallback?: string) => fallback ?? _key,
    formatDateTime: (iso: string) => `on ${iso}`,
  }),
}));

import { ProblemCases } from '@/components/reseller/problem-case-card';

const problem = (over: Record<string, unknown> = {}) => ({
  id: 'case-1',
  kind: 'LOCKED',
  status: 'OPEN',
  codeLast4: 'GHJK',
  appealFrom: '2027-01-07T03:00:00.000Z',
  canAppeal: false,
  hasSlip: false,
  replacementCode: null,
  replacementRedeemed: false,
  decisionReason: null,
  seller: null,
  sellerTyped: false,
  canReopen: false,
  ...over,
});

let cases: Record<string, unknown>[] = [];
let fetchMock: jest.Mock;

beforeEach(() => {
  cases = [problem()];
  fetchMock = jest.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () =>
      url === '/api/reseller/problem-cases' ? { cases } : { ok: true },
  }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

const show = () => render(<ProblemCases refreshKey={0} />);
const sent = (path: string) =>
  fetchMock.mock.calls.find((call) => call[0] === path)?.[1] as {
    method?: string;
    body?: unknown;
  };
const file = () =>
  new File([new Uint8Array([1])], 'slip.png', { type: 'image/png' });

describe('ProblemCases', () => {
  it('shows nothing when the buyer has no case', async () => {
    cases = [];
    const { container } = show();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('tells the buyer the appeal date before it arrives', async () => {
    show();
    expect(
      await screen.findByText(
        'If you still have no working code by on 2027-01-07T03:00:00.000Z, you can appeal here.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send appeal' })).toBeNull();
  });

  it('uploads the slip only with consent', async () => {
    show();
    const upload = await screen.findByRole('button', {
      name: 'Attach payment slip',
    });
    fireEvent.change(screen.getByTestId('slip-file'), {
      target: { files: [file()] },
    });
    expect(upload).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(upload);
    await waitFor(() =>
      expect(sent('/api/reseller/problem-cases/case-1/slip')?.method).toBe(
        'POST'
      )
    );
    const body = sent('/api/reseller/problem-cases/case-1/slip')
      .body as FormData;
    expect(body.get('consent')).toBe('true');
    // the FormData of the test environment turns a File into text, so only its presence is seen
    expect(body.has('file')).toBe(true);
    // the list is read again
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.filter(
          (call) => call[0] === '/api/reseller/problem-cases'
        )
      ).toHaveLength(2)
    );
  });

  it('says so when the upload is refused', async () => {
    fetchMock.mockImplementation(async (url: string) => ({
      ok: url === '/api/reseller/problem-cases',
      status: url === '/api/reseller/problem-cases' ? 200 : 400,
      json: async () => ({ cases }),
    }));
    show();
    await screen.findByRole('button', { name: 'Attach payment slip' });
    fireEvent.change(screen.getByTestId('slip-file'), {
      target: { files: [file()] },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Attach payment slip' })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The image could not be uploaded'
    );
  });

  it('takes an appeal once the date has passed and a slip is attached', async () => {
    cases = [problem({ canAppeal: true, hasSlip: true })];
    show();
    const send = await screen.findByRole('button', { name: 'Send appeal' });
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Tell DavinTrade what happened'), {
      target: { value: 'I paid and it is still locked' },
    });
    fireEvent.click(send);
    await waitFor(() =>
      expect(sent('/api/reseller/problem-cases/case-1/appeal')).toMatchObject({
        method: 'POST',
        body: JSON.stringify({ message: 'I paid and it is still locked' }),
      })
    );
  });

  it('asks for the slip first', async () => {
    cases = [problem({ canAppeal: true })];
    show();
    expect(
      await screen.findByText('Attach your payment slip to appeal.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send appeal' })).toBeDisabled();
  });

  it('says the appeal is with DavinTrade', async () => {
    cases = [problem({ status: 'APPEALED', hasSlip: true })];
    show();
    expect(
      await screen.findByText(
        'Your appeal is with DavinTrade. We will e-mail you the answer.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send appeal' })).toBeNull();
  });

  it('shows why an appeal was not accepted', async () => {
    cases = [problem({ status: 'REJECTED', decisionReason: 'Wrong seller' })];
    show();
    expect(
      await screen.findByText('Your appeal was not accepted: Wrong seller')
    ).toBeInTheDocument();
  });

  it('gives the DavinTrade code to copy', async () => {
    const writeText = jest.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    cases = [problem({ status: 'GRANTED', replacementCode: 'DTR-AB2CD3EF4G' })];
    show();
    expect(await screen.findByText('DTR-AB2CD3EF4G')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    expect(writeText).toHaveBeenCalledWith('DTR-AB2CD3EF4G');
    expect(
      await screen.findByRole('button', { name: 'Copied' })
    ).toBeInTheDocument();
  });

  it('says a used DavinTrade code was used', async () => {
    cases = [
      problem({
        status: 'GRANTED',
        replacementCode: 'DTR-AB2CD3EF4G',
        replacementRedeemed: true,
      }),
    ];
    show();
    expect(
      await screen.findByText('You have used this code.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy code' })).toBeNull();
  });

  it('lets the buyer reopen a case a new code closed', async () => {
    cases = [problem({ status: 'RESOLVED', canReopen: true })];
    show();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'That was not the replacement',
      })
    );
    await waitFor(() =>
      expect(sent('/api/reseller/problem-cases/case-1/reopen')?.method).toBe(
        'POST'
      )
    );
  });

  it("says the buyer's own code worked, with nothing to reopen", async () => {
    cases = [problem({ status: 'RESOLVED' })];
    show();
    expect(
      await screen.findByText('Closed: your code was activated.')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'That was not the replacement' })
    ).toBeNull();
  });

  it('treats a typed name as unproven', async () => {
    cases = [problem({ sellerTyped: true })];
    show();
    expect(
      await screen.findByText('No authorized reseller has this name.')
    ).toBeInTheDocument();
  });

  it('offers no new slip once the appeal is sent', async () => {
    cases = [problem({ status: 'APPEALED', hasSlip: true })];
    show();
    await screen.findByText(
      'Your appeal is with DavinTrade. We will e-mail you the answer.'
    );
    expect(screen.queryByTestId('slip-file')).toBeNull();
  });

  it('never shows a price', async () => {
    cases = [
      problem({ canAppeal: true, hasSlip: true }),
      problem({
        id: 'case-2',
        status: 'GRANTED',
        replacementCode: 'DTR-AB2CD3EF4G',
      }),
    ];
    const { container } = show();
    await screen.findByText('DTR-AB2CD3EF4G');
    expect(container.textContent).not.toMatch(/\$|USD|฿/);
  });
});
