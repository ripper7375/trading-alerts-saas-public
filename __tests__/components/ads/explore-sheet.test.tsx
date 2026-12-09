import React from 'react';
import { existsSync } from 'fs';
import path from 'path';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

import {
  ExploreSheet,
  type ExploreTopic,
} from '@/components/ads/explore-sheet';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

/**
 * TA-P5 (plan §5.5, decision D6): the preview sheet that stands in for the three protected pages of
 * the sidebar on `/terminal-ads`.
 */

let mockPathname = '/terminal-ads';

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({
    src,
    alt,
    width,
    height,
  }: {
    src: string;
    alt: string;
    width: number;
    height: number;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={width} height={height} />
  ),
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: React.forwardRef<
    HTMLAnchorElement,
    React.AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }
  >(function MockLink({ prefetch, children, ...props }, ref) {
    return (
      <a ref={ref} data-prefetch={String(prefetch)} {...props}>
        {children}
      </a>
    );
  }),
}));

const proto = HTMLDialogElement.prototype as unknown as {
  showModal?: () => void;
  close?: () => void;
};
const originalShowModal = proto.showModal;
const originalClose = proto.close;
const showModal = jest.fn(function (this: HTMLDialogElement): void {
  this.setAttribute('open', '');
});

const COPY: Record<ExploreTopic, { title: string; body: string }> = {
  dashboard: {
    title: 'Main Dashboard',
    body: 'See your XAUUSD access, active alert usage (up to 100 on PRO), and recent alert triggers in one place.',
  },
  alerts: {
    title: 'Real-Time Alerts',
    body: 'Create and monitor up to 100 active XAUUSD price and chart-line alerts, filtered by Active, Paused, or Triggered status.',
  },
  notifications: {
    title: 'Notifications',
    body: 'Review your live alert triggers alongside subscription, payment, and security notices from one unified inbox.',
  },
};

function ui(
  topic: ExploreTopic | null,
  onClose: () => void
): React.ReactElement {
  return (
    <LocaleProvider initialPreferences={defaultPreferences}>
      <ExploreSheet topic={topic} onClose={onClose} />
    </LocaleProvider>
  );
}

describe('ExploreSheet', () => {
  beforeEach(() => {
    mockPathname = '/terminal-ads';
    showModal.mockClear();
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    proto.showModal = showModal;
    proto.close = function (this: HTMLDialogElement): void {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  afterEach(() => {
    proto.showModal = originalShowModal;
    proto.close = originalClose;
  });

  it('stays closed and loads no image without a topic', () => {
    render(ui(null, jest.fn()));
    expect(screen.getByTestId('explore-sheet')).not.toHaveAttribute('open');
    expect(screen.queryByRole('img', { hidden: true })).not.toBeInTheDocument();
    expect(showModal).not.toHaveBeenCalled();
  });

  it.each(Object.keys(COPY) as ExploreTopic[])(
    'opens the %s sheet as a named modal dialog with the approved copy and image',
    (topic) => {
      render(ui(topic, jest.fn()));

      expect(showModal).toHaveBeenCalledTimes(1);
      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveAccessibleName(COPY[topic].title);
      expect(dialog).toHaveAccessibleDescription(COPY[topic].body);
      expect(screen.getByText('Included in PRO')).toBeInTheDocument();

      const image = screen.getByRole('img', { name: COPY[topic].title });
      expect(image).toHaveAttribute('src', `/ads/terminal/${topic}.webp`);
      expect(image).toHaveAttribute('width', '1920');
      expect(image).toHaveAttribute('height', '902');
      // the file the sheet names is really served
      expect(
        existsSync(
          path.join(process.cwd(), 'public', 'ads', 'terminal', `${topic}.webp`)
        )
      ).toBe(true);
    }
  );

  it('offers a free account, under the visitor country prefix, without prefetching it', () => {
    mockPathname = '/th/terminal-ads';
    render(ui('dashboard', jest.fn()));

    const cta = screen.getByRole('link', { name: 'Create free account' });
    expect(cta).toHaveAttribute('href', '/th/register?callbackUrl=%2Fterminal');
    expect(cta).toHaveAttribute('data-prefetch', 'false');
    // the primary control holds the focus when the sheet opens
    expect(cta).toHaveFocus();
  });

  it('closes from "Back to workspace", the backdrop and the native close event', () => {
    const onClose = jest.fn();
    render(ui('alerts', onClose));
    const dialog = screen.getByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Back to workspace' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(dialog); // the dimmed area is the dialog itself
    expect(onClose).toHaveBeenCalledTimes(2);

    // `Esc`: the browser closes the dialog, then reports it
    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close'));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('ignores a late close event that arrives after the next sheet has opened', () => {
    // Chrome reports `close` on the next rendered frame: on a throttled tab the visitor's next
    // choice can be open by then, and must stay open.
    const onClose = jest.fn();
    render(ui('alerts', onClose));
    const dialog = screen.getByRole('dialog');

    fireEvent(dialog, new Event('close'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close on a press inside the panel', () => {
    const onClose = jest.fn();
    render(ui('alerts', onClose));
    fireEvent.click(screen.getByText('Included in PRO'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes the dialog when the topic is taken away', () => {
    const view = render(ui('notifications', jest.fn()));
    expect(screen.getByTestId('explore-sheet')).toHaveAttribute('open');
    view.rerender(ui(null, jest.fn()));
    expect(screen.getByTestId('explore-sheet')).not.toHaveAttribute('open');
  });
});
