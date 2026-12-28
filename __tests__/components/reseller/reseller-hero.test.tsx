/**
 * The hero of `/reseller`: each sentence keeps its accent where the translation puts it.
 */
import { render, screen } from '@testing-library/react';

import {
  ResellerHero,
  type ResellerHeroText,
} from '@/components/reseller/reseller-hero';

const text: ResellerHeroText = {
  title: 'Are you a creator?',
  subtitle: 'Need to {highlight} at no cost?',
  subtitleHighlight: 'BUILD',
  stepsTitle: 'Easy steps',
  imageAlt: 'A handshake',
  codes: 'codes',
  guidance: 'guidance',
  sell: 'sell',
  margin: 'You pay us and {highlight}',
  marginHighlight: 'keep the rest',
  marginRange: '(range)',
  redeem: 'redeem',
  reviews: 'reviews',
  bonus: '{highlight} are paid to you',
  bonusHighlight: 'View Bonus payments',
};

describe('ResellerHero', () => {
  it('shows the question, the picture and the seven signs in order', () => {
    render(<ResellerHero text={text} />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Are you a creator?' })
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'A handshake' })).toHaveAttribute(
      'src',
      expect.stringContaining('reseller-hero.jpg')
    );
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent)
    ).toEqual([
      'codes',
      'guidance',
      'sell',
      'You pay us and keep the rest (range)',
      'redeem',
      'reviews',
      'View Bonus payments are paid to you',
    ]);
  });

  it('accents the phrase inside its sentence', () => {
    render(<ResellerHero text={text} />);

    expect(screen.getByText('BUILD').closest('p')).toHaveTextContent(
      'Need to BUILD at no cost?'
    );
    expect(screen.getByText('keep the rest').tagName).toBe('STRONG');
  });
});
