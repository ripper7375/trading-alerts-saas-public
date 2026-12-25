/**
 * "Rate your reseller" on /redeem and the plan pages.
 */

import { render, screen, waitFor } from '@testing-library/react';

import { ReviewPrompts } from '@/components/reseller/review-prompts';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

let answer: { status: number; body: unknown };

beforeEach(() => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en-US');
  global.fetch = jest.fn(async (url: string) =>
    url === '/api/reseller/reviews/mine'
      ? {
          ok: answer.status === 200,
          status: answer.status,
          json: async () => answer.body,
        }
      : { ok: false, status: 404, json: async () => ({}) }
  ) as unknown as typeof fetch;
});

afterEach(() => window.localStorage.clear());

const mount = () =>
  render(
    <LocaleProvider>
      <ReviewPrompts />
    </LocaleProvider>
  );

describe('ReviewPrompts', () => {
  it('asks about each reseller, linking to the reviews page', async () => {
    answer = {
      status: 200,
      body: {
        prompts: [{ partnerHandle: 'ANNA' }, { partnerHandle: 'TONY' }],
      },
    };
    mount();
    expect(
      await screen.findByText(
        'How was your reseller @TONY? Rate them to help other buyers.'
      )
    ).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: 'Rate' });
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/reseller/directory/ANNA',
      '/reseller/directory/TONY',
    ]);
  });

  it.each([
    ['nothing to ask', { status: 200, body: { prompts: [] } }],
    ['reviews off', { status: 404, body: {} }],
    ['signed out', { status: 401, body: {} }],
  ])('shows nothing with %s', async (_, given) => {
    answer = given;
    const { container } = mount();
    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.textContent).toBe('');
  });
});
