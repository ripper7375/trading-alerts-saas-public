/**
 * The entrances to the currency index services are hidden unless the switch is
 * exactly "true". Only the links and the widget go: nothing else is disabled.
 *
 * @module __tests__/lib/features/currency-index-entry.test
 */

import { render, screen } from '@testing-library/react';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));
jest.mock('next/navigation', () => ({
  usePathname: () => '/terminal',
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));
jest.mock('@/components/ui/pro-upgrade-modal', () => ({
  ProUpgradeModal: () => null,
}));
jest.mock('@/components/market/useCurrencyGoldIndices', () => ({
  useCurrencyGoldIndices: () => ({ indices: [], isLoading: true }),
}));

import { ProPageNav } from '@/components/currency-index-pro/pro-page-nav';
import { CurrencyIndexHeroWidget } from '@/components/market/currency-index-hero-widget';
import { CurrencyIndexProUpgradeCard } from '@/components/market/currency-index-pro-upgrade-card';
import { ProFeatureLinks } from '@/components/sidebar/pro-feature-links';
import { isCurrencyIndexEntryOpen } from '@/lib/features/currency-index-entry';

const NAME = 'NEXT_PUBLIC_CURRENCY_INDEX_ENTRY_ENABLED';
const before = process.env[NAME];

afterEach(() => {
  process.env[NAME] = before;
});

describe.each([undefined, 'false', 'TRUE', '1'])(
  'with the switch set to %s',
  (value) => {
    beforeEach(() => {
      if (value === undefined) delete process.env[NAME];
      else process.env[NAME] = value;
    });

    it('is closed', () => {
      expect(isCurrencyIndexEntryOpen()).toBe(false);
    });

    it.each([
      ['the hero widget', <CurrencyIndexHeroWidget key="w" />],
      ['the sidebar links', <ProFeatureLinks key="s" locked={false} />],
      ['the locked sidebar links', <ProFeatureLinks key="l" locked />],
      ['the upgrade card', <CurrencyIndexProUpgradeCard key="c" />],
    ])('renders nothing for %s', (_name, element) => {
      const { container } = render(element);
      expect(container).toBeEmptyDOMElement();
    });

    it('keeps the workbench link and drops the screener link', () => {
      render(<ProPageNav />);
      expect(screen.getAllByRole('link')).toHaveLength(1);
      expect(screen.getByRole('link')).toHaveAttribute('href', '/terminal');
    });
  }
);

describe('with the switch set to true', () => {
  beforeEach(() => {
    process.env[NAME] = 'true';
  });

  it('shows both sidebar links again', () => {
    render(<ProFeatureLinks locked={false} />);
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href'))
    ).toEqual(['/pro/currency-index', '/pro/currency-index/compare']);
  });

  it('shows the screener link in the page navigation again', () => {
    render(<ProPageNav />);
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });
});
