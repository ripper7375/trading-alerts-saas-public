import { render, screen } from '@testing-library/react';

import {
  RemitterLanding,
  type RemitterLandingText,
} from '@/components/remitter/remitter-landing';

const text: RemitterLandingText = {
  heroTitle: 'Earn {range} from Money Sending to us',
  feeRange: '15% – 20%',
  heroImageAlt: 'Remittance agent sending USD to DavinTrade',
  howTitle: 'How it works?',
  steps: [
    'Step one',
    'Step two',
    'Step three',
    'Step four',
    'Step five',
    'You retain an average of {range} of the amount as your earnings.',
  ],
  countriesTitle:
    'Applications open strictly for candidates in these 13 countries only',
  countriesImageAlt: 'Map showing the 13 eligible countries',
  ctaText: 'Click below to open a remittance agent account.',
  ctaButton: 'Open Remittance Agent Account',
};

describe('RemitterLanding', () => {
  it('renders a disabled placeholder button when applyHref is omitted', () => {
    render(
      <RemitterLanding
        text={text}
        stepNumbers={['1', '2', '3', '4', '5', '6']}
      />
    );

    const button = screen.getByRole('button', {
      name: 'Open Remittance Agent Account',
    });
    expect(button).toBeDisabled();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('renders the CTA as a link when applyHref is provided', () => {
    render(
      <RemitterLanding
        text={text}
        stepNumbers={['1', '2', '3', '4', '5', '6']}
        applyHref="/remitter/apply"
      />
    );

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Earn 15% – 20% from Money Sending to us',
      })
    ).toBeInTheDocument();

    expect(
      screen.getByRole('img', {
        name: 'Remittance agent sending USD to DavinTrade',
      })
    ).toHaveAttribute('src', expect.stringContaining('Image1.jpeg'));

    expect(
      screen.getByRole('img', {
        name: 'Map showing the 13 eligible countries',
      })
    ).toHaveAttribute('src', expect.stringContaining('Image2.jpeg'));

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(6);
    expect(items[5]).toHaveTextContent(
      'You retain an average of 15% – 20% of the amount as your earnings.'
    );

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: 'Applications open strictly for candidates in these 13 countries only',
      })
    ).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: 'Open Remittance Agent Account' })
    ).toHaveAttribute('href', '/remitter/apply');
  });
});
