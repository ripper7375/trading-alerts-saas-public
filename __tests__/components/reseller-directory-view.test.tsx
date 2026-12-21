/**
 * The public /reseller/directory view (Milestone 6d): the buyer notice is always on screen, the
 * three statuses carry their exact warnings, an empty result says "do NOT send payment", a
 * suspended or former partner shows no contact detail, the search is a plain GET form (so the URL
 * carries the whole search), and links to external channels are noopener noreferrer.
 */

import { render, screen, within } from '@testing-library/react';

import {
  DirectoryView,
  directoryHref,
} from '@/components/reseller/directory/directory-view';
import { LocaleProvider } from '@/lib/context/locale-context';
import type { DirectoryItem, DirectoryPage } from '@/lib/reseller/directory';

const VERIFIED: DirectoryItem = {
  partnerHandle: 'TONY',
  country: 'TH',
  status: 'VERIFIED_ACTIVE',
  displayName: 'Tony Gold Deals',
  primaryPlatform: 'TIKTOK',
  primaryChannelUrl: 'https://tiktok.com/@tony',
  publicContactChannel: 'LINE',
  publicContactHandle: '@tonygold',
  verifiedSinceYearMonth: '2026-03',
};

function page(
  items: DirectoryItem[],
  over: Partial<DirectoryPage> = {}
): DirectoryPage {
  return {
    mode: 'verify',
    items,
    page: 1,
    pageSize: 24,
    total: items.length,
    totalPages: 1,
    ...over,
  };
}

function mount(element: React.ReactElement) {
  return render(<LocaleProvider>{element}</LocaleProvider>);
}

const INPUT = { q: '', country: '' };

describe('DirectoryView', () => {
  it('always shows the buyer-protection and PDPA notice, even when the program is off', () => {
    mount(<DirectoryView state="disabled" />);

    const notice = screen.getByRole('complementary');
    expect(notice).toHaveTextContent('davintrade.app/redeem');
    expect(notice).toHaveTextContent(
      'never asks you to pay an unverified account'
    );
    expect(notice).toHaveTextContent('Privacy / PDPA Notice:');
    expect(notice).toHaveTextContent(
      'official police reports, subpoenas, and court orders'
    );
    expect(within(notice).getByRole('link')).toHaveAttribute('href', '/help');
    expect(screen.getByRole('status')).toHaveTextContent(
      'not available right now'
    );
    expect(screen.queryByRole('search')).toBeNull();
  });

  it('renders a verified card with the public profile only', () => {
    mount(
      <DirectoryView
        state="ready"
        countries={['TH']}
        input={INPUT}
        result={page([VERIFIED], { mode: 'browse' })}
      />
    );

    expect(screen.getByText('@TONY')).toBeInTheDocument();
    expect(screen.getByText('Verified Active')).toBeInTheDocument();
    expect(screen.getByText('Tony Gold Deals')).toBeInTheDocument();
    expect(screen.getByText('@tonygold')).toBeInTheDocument();
    expect(screen.getByText('2026-03')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /TikTok/ });
    expect(link).toHaveAttribute('href', 'https://tiktok.com/@tony');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
  });

  it('warns on a suspended partner and shows nothing else about them', () => {
    mount(
      <DirectoryView
        state="ready"
        countries={['TH']}
        input={{ q: '@tony', country: '' }}
        result={page([
          { partnerHandle: 'TONY', country: 'TH', status: 'SUSPENDED' },
        ])}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Temporarily suspended — do NOT send payment until status returns to Verified Active.'
    );
    expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull();
    expect(screen.queryByText('Platform')).toBeNull();
  });

  it('warns on a partner who is no longer authorized', () => {
    mount(
      <DirectoryView
        state="ready"
        countries={[]}
        input={{ q: 'tony', country: '' }}
        result={page([
          {
            partnerHandle: 'TONY',
            country: 'TH',
            status: 'NO_LONGER_AUTHORIZED',
          },
        ])}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'No longer an authorized reseller — do NOT send payment.'
    );
  });

  it('says "Not found ... Do NOT send payment" for an unknown handle', () => {
    mount(
      <DirectoryView
        state="ready"
        countries={[]}
        input={{ q: '@nobody', country: '' }}
        result={page([])}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      "Not found in DavinTrade's official Authorized Reseller Directory. Do NOT send payment to unverified accounts."
    );
  });

  it('keeps a country from the URL selectable and the search a plain GET form', () => {
    mount(
      <DirectoryView
        state="ready"
        countries={['TH']}
        input={{ q: 'tony', country: 'VN' }}
        result={page([], { mode: 'browse' })}
      />
    );

    const form = screen.getByRole('search');
    expect(form).toHaveAttribute('method', 'get');
    expect(form).toHaveAttribute('action', '/reseller/directory');
    expect(screen.getByLabelText('Country')).toHaveValue('VN');
    expect(screen.getByLabelText('Handle or channel name')).toHaveValue('tony');
    expect(screen.getByLabelText('Handle or channel name')).toHaveAttribute(
      'maxlength',
      '64'
    );
  });

  it('shows previous and next links that keep the whole search in the URL', () => {
    mount(
      <DirectoryView
        state="ready"
        countries={['TH']}
        input={{ q: 'to', country: 'TH' }}
        result={page([VERIFIED], {
          mode: 'verify',
          page: 2,
          totalPages: 3,
          total: 60,
        })}
      />
    );

    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute(
      'href',
      '/reseller/directory?country=TH&q=to'
    );
    expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute(
      'href',
      '/reseller/directory?country=TH&q=to&page=3'
    );
  });

  it('answers an invalid query with a hint, still under the notice', () => {
    mount(
      <DirectoryView
        state="invalid"
        countries={[]}
        input={{ q: '%%', country: '' }}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent('letters, digits');
    expect(screen.getByRole('complementary')).toBeInTheDocument();
  });
});

describe('directoryHref', () => {
  it('writes only what is set', () => {
    expect(directoryHref({ q: '', country: '' }, 1)).toBe(
      '/reseller/directory'
    );
    expect(directoryHref({ q: '@a b', country: 'TH' }, 2)).toBe(
      '/reseller/directory?country=TH&q=%40a+b&page=2'
    );
  });
});
