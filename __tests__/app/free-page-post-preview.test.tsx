/**
 * TA-P8: `/free` tells its workspace, on the server, whether this is a Free account and whether the
 * AI Analyst is live for everybody (the same rule `/pricing` uses, decision Q3).
 */

import type React from 'react';

import { getServerSession } from 'next-auth';

import FreePage from '@/app/free/page';

jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('@/lib/i18n/server-metadata', () => ({
  localizedMetadata: jest.fn(),
}));
jest.mock('@/app/free/free-workspace', () => ({
  FreeWorkspace: () => null,
}));

const mockSession = getServerSession as jest.MockedFunction<
  typeof getServerSession
>;

const ENV_NAMES = ['REPLY_ENABLED', 'REPLY_ALLOWED_USER_IDS'] as const;
const saved = ENV_NAMES.map((name) => [name, process.env[name]] as const);

afterEach(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  jest.clearAllMocks();
});

async function propsFor(tier: string | undefined) {
  mockSession.mockResolvedValue({ user: { id: 'u', tier } });
  const element = (await FreePage()) as React.ReactElement<{
    isFreeTier?: boolean;
    aiAnalystEnabled?: boolean;
  }>;
  return element.props;
}

it.each([
  ['FREE', true],
  [undefined, true],
  ['PRO', false],
])('tier %s gives isFreeTier %s', async (tier, expected) => {
  expect((await propsFor(tier)).isFreeTier).toBe(expected);
});

it.each([
  [undefined, undefined, false],
  ['true', undefined, true],
  ['true', 'user-1', false],
])(
  'REPLY_ENABLED=%s with allow-list %s gives aiAnalystEnabled %s',
  async (enabled, allowList, expected) => {
    for (const name of ENV_NAMES) delete process.env[name];
    if (enabled !== undefined) process.env['REPLY_ENABLED'] = enabled;
    if (allowList !== undefined) {
      process.env['REPLY_ALLOWED_USER_IDS'] = allowList;
    }
    expect((await propsFor('FREE')).aiAnalystEnabled).toBe(expected);
  }
);
