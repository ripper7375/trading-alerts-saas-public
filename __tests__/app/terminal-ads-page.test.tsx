/**
 * TA-P4: `/terminal-ads` reads `TERMINAL_ADS_LIVE_AI` on the server, per request, through
 * `isTerminalAdsLiveAiEnabled(process.env)`, and passes the answer to the workspace. Today the answer
 * is always false (`REPLY_ENABLED` is set nowhere), so the page always runs the guided chat.
 */

const mockConnection = jest.fn(async () => undefined);
jest.mock('next/server', () => ({ connection: () => mockConnection() }));
jest.mock('@/lib/i18n/server-metadata', () => ({
  localizedMetadata: jest.fn(),
}));
jest.mock('@/app/terminal-ads/terminal-ads-workspace', () => ({
  TerminalAdsWorkspace: () => null,
}));

import TerminalAdsPage from '@/app/terminal-ads/page';

const KEYS = [
  'TERMINAL_ADS_LIVE_AI',
  'REPLY_ENABLED',
  'REPLY_ALLOWED_USER_IDS',
];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
  mockConnection.mockClear();
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

async function liveAiOfPage(): Promise<unknown> {
  const element = (await TerminalAdsPage()) as React.ReactElement<{
    liveAi: boolean;
  }>;
  return element.props.liveAi;
}

describe('TerminalAdsPage', () => {
  it('opts into request-time rendering before it reads the environment', async () => {
    await liveAiOfPage();
    expect(mockConnection).toHaveBeenCalledTimes(1);
  });

  it('passes liveAi=false when nothing is set', async () => {
    expect(await liveAiOfPage()).toBe(false);
  });

  it('passes liveAi=false when the flag is on but the analyst is not live', async () => {
    process.env.TERMINAL_ADS_LIVE_AI = 'true';
    expect(await liveAiOfPage()).toBe(false);
    process.env.REPLY_ENABLED = 'true';
    process.env.REPLY_ALLOWED_USER_IDS = 'u1';
    expect(await liveAiOfPage()).toBe(false);
  });

  it('passes liveAi=true only with the flag on and the analyst live', async () => {
    process.env.TERMINAL_ADS_LIVE_AI = 'true';
    process.env.REPLY_ENABLED = 'true';
    expect(await liveAiOfPage()).toBe(true);
  });
});
