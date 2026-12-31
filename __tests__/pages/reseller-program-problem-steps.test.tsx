/**
 * @jest-environment node
 */

/**
 * `/reseller` steps for a code that does not work (problem cases). They exist only while claim on
 * redeem is on: with it off a customer never holds a locked code. The steps stay numbered in one
 * continuous sequence.
 */
jest.mock('server-only', () => ({}));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('@/lib/auth/session', () => ({
  getSession: jest.fn(async () => null),
}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
jest.mock('@/lib/i18n/server-metadata', () => ({
  localizedMetadata: jest.fn(),
}));
jest.mock('@/lib/i18n/server-translator', () => ({
  getServerLocaleTools: jest.fn(async () => ({
    // `{days}` is kept so the test sees it being filled
    t: (key: string) =>
      key === 'reseller.landing.appeal_text' ? `${key} {days}` : key,
    language: 'en-US',
  })),
}));
jest.mock('@/lib/reseller/config', () => ({
  isResellerProgramEnabled: jest.fn(async () => true),
  isResellerClaimEnabled: jest.fn(),
  getResellerSettings: jest.fn(async () => ({
    settings: { codeDurationDays: { value: 30 } },
  })),
}));
jest.mock('@/lib/sample-code/config', () => ({
  getSampleCodeSettings: jest.fn(async () => ({ effectiveEnabled: false })),
}));

import ResellerProgramPage from '@/app/(marketing)/reseller/page';
import { isResellerClaimEnabled } from '@/lib/reseller/config';

const claimEnabled = isResellerClaimEnabled as jest.Mock;

/** Every text child of the rendered element tree, in order. */
function collect(node: unknown, texts: string[]): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (typeof node === 'string') {
    texts.push(node);
    return;
  }
  if (Array.isArray(node)) {
    node.forEach((child) => collect(child, texts));
    return;
  }
  const element = node as { props?: { children?: unknown } };
  collect(element.props?.children, texts);
}

async function render(claim: boolean): Promise<string[]> {
  claimEnabled.mockResolvedValue(claim);
  const texts: string[] = [];
  collect(await ResellerProgramPage(), texts);
  return texts;
}

const stepNumbers = (texts: string[]): string[] =>
  texts.filter((text) => /^\d+([.,]\d+)?$/.test(text));

const PROBLEM_KEYS = [
  'reseller.landing.problem_title',
  'reseller.landing.problem_text',
  'reseller.landing.appeal_title',
];

const upTo = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => String(index + 1));

describe('/reseller: a code that does not work', () => {
  it('says nothing of it while claim on redeem is off', async () => {
    const texts = await render(false);

    for (const key of PROBLEM_KEYS) expect(texts).not.toContain(key);
    expect(texts.join(' ')).not.toContain('reseller.landing.appeal_text');
    expect(stepNumbers(texts)).toEqual(upTo(8));
  });

  it('adds the two steps where they happen and numbers all steps in one sequence', async () => {
    const texts = await render(true);

    expect(stepNumbers(texts)).toEqual(upTo(11));
    const order = [
      'reseller.landing.send_title',
      'reseller.landing.problem_title',
      'reseller.landing.step5_title',
      'reseller.landing.auto_title',
      'reseller.landing.appeal_title',
      'reseller.landing.reviews_title',
    ];
    const positions = order.map((key) => texts.indexOf(key));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('takes the length of the DavinTrade code from the settings', async () => {
    const texts = await render(true);

    expect(texts).toContain('reseller.landing.appeal_text 30');
  });
});
