import { render, screen, within } from '@testing-library/react';

let mockLanguage = 'en-US';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    language: mockLanguage,
    formatDateTime: (utc: number | string | Date) =>
      new Date(utc).toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
  }),
}));

import {
  TopUpHistory,
  type TopUpHistoryLabels,
} from '@/components/usage/top-up-history';
import type { TopUpRow } from '@/lib/billing/pro-countdown/types';

const LABELS: TopUpHistoryLabels = {
  title: 'Top-up history',
  amount: '{amount} added',
  code: 'Code ending {last4}',
  empty: 'No top-ups to show yet.',
  note: 'Each row is a Reseller code you redeemed. Its days were added to your PRO end date.',
};

const ROWS: TopUpRow[] = [
  { redeemedAt: '2026-12-21T07:03:00.000Z', dayCount: 30, codeLast4: '7K3Q' },
  { redeemedAt: '2026-11-21T02:41:00.000Z', dayCount: 30, codeLast4: '9XPD' },
];

beforeEach(() => {
  mockLanguage = 'en-US';
});

describe('TopUpHistory', () => {
  it('lists each top-up newest first as given', () => {
    render(<TopUpHistory rows={ROWS} labels={LABELS} />);
    expect(screen.getByText('Top-up history')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('2026-12-21 07:03 UTC');
    expect(items[0]).toHaveTextContent('30 days added');
    expect(items[0]).toHaveTextContent('Code ending 7K3Q');
    expect(items[1]).toHaveTextContent('2026-11-21 02:41 UTC');
    expect(items[1]).toHaveTextContent('Code ending 9XPD');
    expect(screen.getByText(LABELS.note)).toBeInTheDocument();
  });

  it('keeps the code characters left to right', () => {
    const { container } = render(<TopUpHistory rows={ROWS} labels={LABELS} />);
    const marks = Array.from(container.querySelectorAll('bdi[dir="ltr"]'));
    expect(marks.map((m) => m.textContent)).toEqual(['7K3Q', '9XPD']);
  });

  it('uses the singular unit for one day', () => {
    render(
      <TopUpHistory
        rows={[
          {
            redeemedAt: '2026-12-21T07:03:00.000Z',
            dayCount: 1,
            codeLast4: 'ABCD',
          },
        ]}
        labels={LABELS}
      />
    );
    const item = screen.getByRole('listitem');
    expect(within(item).getByText('1 day added')).toBeInTheDocument();
  });

  it('shows the empty message and no list when there are no rows', () => {
    render(<TopUpHistory rows={[]} labels={LABELS} />);
    expect(screen.getByText('No top-ups to show yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByText(LABELS.note)).toBeNull();
  });

  it('ar: the amount takes its unit from Intl', () => {
    mockLanguage = 'ar';
    render(<TopUpHistory rows={ROWS} labels={LABELS} />);
    const first = screen.getAllByRole('listitem')[0];
    expect(first?.textContent).not.toContain('days');
  });
});
