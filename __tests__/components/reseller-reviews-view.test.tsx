/**
 * One partner's reviews page: the card, the rules and the published reviews of a verified, listed
 * partner; today's warning card for any other; "do NOT send payment" for an unknown handle.
 */

import { render, screen } from '@testing-library/react';

import { ReviewsView } from '@/components/reseller/directory/reviews-view';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';
import type { DirectoryItem } from '@/lib/reseller/directory';
import type { PublicReviewDto } from '@/lib/reseller/reviews';

const VERIFIED: DirectoryItem = {
  partnerHandle: 'TONY',
  country: 'TH',
  status: 'VERIFIED_ACTIVE',
  displayName: 'Tony Gold Deals',
  ratingCount: 1,
};

const review = (over: Partial<PublicReviewDto> = {}): PublicReviewDto => ({
  authorDisplay: 'S***',
  authorCountry: 'TH',
  month: '2026-12',
  activated: true,
  rating: 4,
  body: 'Active the same day <b>no html</b>',
  replyBody: null,
  ...over,
});

jest.mock('next/navigation', () => ({
  ...jest.requireActual('next/navigation'),
  useRouter: () => ({ refresh: jest.fn() }),
}));

beforeEach(() => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en-US');
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      allowed: true,
      maxStars: 5,
      held: false,
      review: null,
    }),
  })) as unknown as typeof fetch;
});
afterEach(() => window.localStorage.clear());

function mount(props: Partial<React.ComponentProps<typeof ReviewsView>> = {}) {
  return render(
    <LocaleProvider>
      <ReviewsView
        handle="TONY"
        item={VERIFIED}
        reviews={[review()]}
        page={1}
        totalPages={1}
        reviewsOn={false}
        {...props}
      />
    </LocaleProvider>
  );
}

const RULES = /Review rules: write about your own purchase/;

describe('ReviewsView', () => {
  it('shows the card, the rules and each review as plain text', () => {
    mount({
      reviews: [
        review({ replyBody: 'Thank you' }),
        review({ authorDisplay: null, activated: false, rating: 2 }),
      ],
    });
    expect(screen.getByText('@TONY')).toBeInTheDocument();
    expect(screen.getByText(RULES)).toHaveTextContent('support@davintrade.app');
    expect(screen.getByText('S***')).toBeInTheDocument();
    expect(screen.getByText('DavinTrade member')).toBeInTheDocument();
    expect(screen.getByText('Activated')).toBeInTheDocument();
    expect(screen.getByText('Not activated')).toBeInTheDocument();
    expect(screen.getByLabelText('4 out of 5 stars')).toBeInTheDocument();
    expect(screen.getByLabelText('2 out of 5 stars')).toBeInTheDocument();
    expect(screen.getByText("Reseller's reply")).toBeInTheDocument();
    expect(screen.getByText('Thank you')).toBeInTheDocument();
    expect(screen.getAllByText('2026-12')).toHaveLength(2);
    // a comment is text, never markup
    expect(screen.getAllByText(/<b>no html<\/b>/)).toHaveLength(2);
    // the card does not link to the page it is on
    expect(screen.queryByRole('link', { name: 'See reviews' })).toBeNull();
  });

  it('says when there are no reviews yet', () => {
    mount({ item: { ...VERIFIED, ratingCount: 0 }, reviews: [] });
    expect(screen.getAllByText('No reviews yet').length).toBeGreaterThan(0);
    expect(screen.getByText(RULES)).toBeInTheDocument();
  });

  it('pages through the reviews', () => {
    mount({ page: 2, totalPages: 3 });
    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute(
      'href',
      '/reseller/directory/TONY'
    );
    expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute(
      'href',
      '/reseller/directory/TONY?page=3'
    );
  });

  it('shows only the warning card of a suspended partner', () => {
    mount({
      item: { partnerHandle: 'TONY', country: 'TH', status: 'SUSPENDED' },
      reviews: [],
    });
    expect(screen.getByRole('alert')).toHaveTextContent('do NOT send payment');
    expect(screen.queryByText(RULES)).toBeNull();
    expect(screen.queryByText('No reviews yet')).toBeNull();
  });

  it('says an unknown handle was not found', () => {
    mount({ item: null, reviews: [] });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Do NOT send payment to unverified accounts.'
    );
    expect(
      screen.getByRole('link', { name: 'Back to the directory' })
    ).toHaveAttribute('href', '/reseller/directory');
  });
});

describe('the customer form on the reviews page', () => {
  it('is there in every partner status while reviews are on (D13)', async () => {
    mount({
      item: { partnerHandle: 'TONY', country: 'TH', status: 'SUSPENDED' },
      reviews: [],
      reviewsOn: true,
    });
    expect(await screen.findByText('Rate this reseller')).toBeInTheDocument();
  });

  it('is absent while reviews are off or for an unknown handle', () => {
    mount({ reviewsOn: false });
    mount({ item: null, reviews: [], reviewsOn: true });
    expect(global.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/reseller/reviews/mine'),
      expect.anything()
    );
  });
});
