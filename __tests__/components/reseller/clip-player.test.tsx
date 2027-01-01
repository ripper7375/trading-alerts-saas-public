import { fireEvent, render, screen } from '@testing-library/react';

import { ClipPlayer } from '@/components/reseller/clip-player';

const clips = [
  { language: 'en', label: 'English', videoId: 'aaaaaaaaaaa' },
  { language: 'th', label: 'ไทย', videoId: 'bbbbbbbbbbb' },
];

function frame(): HTMLIFrameElement {
  return screen.getByTitle('Example video') as HTMLIFrameElement;
}

describe('ClipPlayer', () => {
  function show(language: string): void {
    render(
      <ClipPlayer
        clips={clips}
        language={language}
        title="Example video"
        languageLabel="Video language"
      />
    );
  }

  it("starts on the visitor's language, on the no-cookie embed domain", () => {
    show('th');

    expect(frame().src).toBe(
      'https://www.youtube-nocookie.com/embed/bbbbbbbbbbb?rel=0&playsinline=1'
    );
    expect(screen.getByRole('button', { name: 'ไทย' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('switches the clip when another language is chosen', () => {
    show('de');
    expect(frame().src).toContain('aaaaaaaaaaa');

    fireEvent.click(screen.getByRole('button', { name: 'ไทย' }));

    expect(frame().src).toContain('bbbbbbbbbbb');
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
  });
});
