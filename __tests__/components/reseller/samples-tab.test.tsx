/**
 * `/reseller/dashboard`, the "Free samples" tab (M5): own codes, counts, copying, marking handed out
 * and the fixed "free, never sell" reminder.
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SamplesTab } from '@/components/reseller/dashboard/samples-tab';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

const sample = (over: Record<string, unknown> = {}) => ({
  id: 'sc1',
  sequenceLabel: 'FS-20261222-7Q4K-001',
  code: 'FREE-TON-ABCDEFGHJK',
  status: 'ACTIVE',
  expiresAt: '2027-02-20T00:00:00.000Z',
  handedOutAt: null,
  handedOutNote: null,
  redeemedAt: null,
  ...over,
});

let samples = [sample()];
let loadOk = true;
let saveOk = true;

const fetchMock = jest.fn(
  async (url: string, init?: { method?: string; body?: string }) => {
    if (init?.method === 'PATCH') {
      return { ok: saveOk, status: saveOk ? 200 : 404, json: async () => ({}) };
    }
    return {
      ok: loadOk,
      status: loadOk ? 200 : 500,
      json: async () => ({
        samples,
        counts: {
          issued: 9,
          available: 4,
          redeemed: 3,
          convertedWithYou: 2,
        },
      }),
    };
  }
);

const originalFetch = global.fetch;
beforeEach(() => {
  fetchMock.mockClear();
  samples = [sample()];
  loadOk = true;
  saveOk = true;
  global.fetch = fetchMock as unknown as typeof fetch;
  window.localStorage.setItem(
    LOCALE_STORAGE_KEY,
    JSON.stringify({
      countryCode: 'US',
      language: 'en-US',
      timezone: 'America/New_York',
      dateFormat: 'MDY',
      timeFormat: '12h',
      currency: 'USD',
    })
  );
});
afterAll(() => {
  global.fetch = originalFetch;
});

const show = () =>
  render(
    <LocaleProvider>
      <SamplesTab />
    </LocaleProvider>
  );

it('shows the reminder, the four counts and the code', async () => {
  show();
  await screen.findByText('FREE-TON-ABCDEFGHJK');

  expect(screen.getByTestId('samples-reminder')).toHaveTextContent(
    /free.*never sell/i
  );
  expect(screen.getByTestId('samples-count-issued')).toHaveTextContent('9');
  expect(screen.getByTestId('samples-count-available')).toHaveTextContent('4');
  expect(screen.getByTestId('samples-count-redeemed')).toHaveTextContent('3');
  expect(screen.getByTestId('samples-count-converted')).toHaveTextContent('2');
  expect(screen.getByText('Active')).toBeInTheDocument();
});

it('copies the code, and the share link with the code after #', async () => {
  const user = userEvent.setup();
  const writeText = jest.spyOn(navigator.clipboard, 'writeText');
  show();

  await user.click(await screen.findByRole('button', { name: 'Copy code' }));
  expect(writeText).toHaveBeenLastCalledWith('FREE-TON-ABCDEFGHJK');
  await user.click(screen.getByRole('button', { name: 'Copy link' }));
  expect(writeText).toHaveBeenLastCalledWith(
    `${window.location.origin}/redeem#code=FREE-TON-ABCDEFGHJK`
  );
});

it('marks a code handed out with a note, then reads the list again', async () => {
  const user = userEvent.setup();
  show();
  await user.click(
    await screen.findByRole('button', { name: 'Mark handed out' })
  );
  await user.type(screen.getByLabelText('Note (optional)'), 'meetup');
  await user.click(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  expect(fetchMock.mock.calls[1]).toEqual([
    '/api/reseller/samples/sc1',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ note: 'meetup' }),
    }),
  ]);
});

it('keeps the note open and says so when saving fails', async () => {
  saveOk = false;
  const user = userEvent.setup();
  show();
  await user.click(
    await screen.findByRole('button', { name: 'Mark handed out' })
  );
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The change could not be saved'
  );
  expect(screen.getByLabelText('Note (optional)')).toBeInTheDocument();
});

it('offers no copy on a used code and no hand-out on a revoked one', async () => {
  samples = [
    sample({
      id: 'used',
      sequenceLabel: 'A-002',
      status: 'REDEEMED',
      redeemedAt: '2026-12-23T10:00:00.000Z',
    }),
    sample({ id: 'gone', sequenceLabel: 'A-003', status: 'REVOKED' }),
  ];
  show();
  const used = (await screen.findByText('A-002')).closest('tr')!;
  const gone = screen.getByText('A-003').closest('tr')!;

  expect(screen.queryByRole('button', { name: 'Copy code' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
  expect(within(used).getByText('12/23/2026')).toBeInTheDocument();
  expect(within(gone).queryByRole('button')).toBeNull();
});

it('says when there are none, and offers a retry when loading fails', async () => {
  samples = [];
  const { unmount } = show();
  await screen.findByText('You have no free sample codes yet.');
  unmount();

  loadOk = false;
  show();
  await screen.findByRole('button', { name: 'Try again' });
});
