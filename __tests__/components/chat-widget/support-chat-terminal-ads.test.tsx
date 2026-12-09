import React from 'react';
import { render } from '@testing-library/react';
import { describe, it, expect, beforeEach } from '@jest/globals';

import { SupportChatProvider } from '@/components/chat-widget/chat-context';

/**
 * TA-P5 (TA-P4 finding F-1): on the signed-out ad route the support chat opens no socket, so the page
 * asks for no `GET /api/chat/token` and retries no `wss://` connection. Everywhere else it connects as
 * before.
 */

let mockPathname: string | null = '/';

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

const mockInitSocket = jest.fn(() => Promise.resolve(null));

jest.mock('@/lib/socket-client', () => ({
  __esModule: true,
  chatSocketManager: {
    initSocket: () => mockInitSocket(),
    sendMessage: jest.fn(),
  },
}));

function ui(): React.ReactElement {
  return (
    <SupportChatProvider>
      <div />
    </SupportChatProvider>
  );
}

describe('SupportChatProvider and the ad route', () => {
  beforeEach(() => mockInitSocket.mockClear());

  it.each([
    '/terminal-ads',
    '/th/terminal-ads',
    '/terminal-ads/preview-used',
    '/th/terminal-ads/preview-used',
  ])('opens no socket on %s', (pathname) => {
    mockPathname = pathname;
    render(ui());
    expect(mockInitSocket).not.toHaveBeenCalled();
  });

  it.each(['/', '/terminal', '/free', '/pricing', '/th', null])(
    'connects on %s',
    (pathname) => {
      mockPathname = pathname;
      render(ui());
      expect(mockInitSocket).toHaveBeenCalledTimes(1);
    }
  );

  it('connects once the visitor leaves the ad route for another page', () => {
    mockPathname = '/terminal-ads';
    const view = render(ui());
    expect(mockInitSocket).not.toHaveBeenCalled();

    mockPathname = '/pricing';
    view.rerender(ui());
    expect(mockInitSocket).toHaveBeenCalledTimes(1);

    // a further navigation does not start it again
    mockPathname = '/';
    view.rerender(ui());
    expect(mockInitSocket).toHaveBeenCalledTimes(1);
  });
});
