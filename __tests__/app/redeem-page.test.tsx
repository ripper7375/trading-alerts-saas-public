/**
 * @jest-environment node
 */

/**
 * `/redeem` decides on the server whether the browser collects device traits:
 * only for a signed-in visitor, and only while the link check is collecting.
 *
 * @module __tests__/app/redeem-page.test
 */

import type { ReactElement } from 'react';

const mockSession = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  getSession: () => mockSession(),
}));
const mockCollecting = jest.fn();
jest.mock('@/lib/sample-code/config', () => ({
  isSampleLinkCheckCollecting: () => mockCollecting(),
}));
jest.mock('@/components/reseller/redeem-view', () => ({
  RedeemView: () => null,
}));
jest.mock('@/components/legal/access-notice', () => ({
  AccessNotice: () => null,
}));

import RedeemPage from '@/app/redeem/page';

async function viewProps(): Promise<unknown> {
  const page = (await RedeemPage()) as ReactElement<{
    children: ReactElement[];
  }>;
  return page.props.children[0]?.props;
}

beforeEach(() => {
  jest.resetAllMocks();
  mockSession.mockResolvedValue({ user: { id: 'u1' } });
});

describe('/redeem', () => {
  it.each([true, false])(
    'passes the collect switch (%p) to a signed-in visitor’s form',
    async (collecting) => {
      mockCollecting.mockResolvedValue(collecting);
      expect(await viewProps()).toEqual({
        signedIn: true,
        collectDeviceTraits: collecting,
      });
    }
  );

  it('neither reads the switch nor collects for a signed-out visitor', async () => {
    mockSession.mockResolvedValue(null);
    mockCollecting.mockResolvedValue(true);
    expect(await viewProps()).toEqual({
      signedIn: false,
      collectDeviceTraits: false,
    });
    expect(mockCollecting).not.toHaveBeenCalled();
  });
});
