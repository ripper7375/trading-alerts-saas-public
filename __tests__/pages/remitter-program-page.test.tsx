/**
 * @jest-environment node
 */

jest.mock('@/lib/i18n/server-metadata', () => ({
  localizedMetadata: jest.fn(async (title, description) => ({
    title: title.fallback,
    description: description?.fallback,
  })),
}));
jest.mock('@/lib/i18n/server-translator', () => ({
  getServerLocaleTools: jest.fn(async () => ({
    t: (key: string) => key,
    language: 'en-US',
  })),
}));

import RemitterProgramPage, {
  generateMetadata,
} from '@/app/(marketing)/remitter/page';
import { localizedMetadata } from '@/lib/i18n/server-metadata';

describe('/remitter page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('builds localized metadata for the landing page', async () => {
    const meta = await generateMetadata();
    expect(localizedMetadata).toHaveBeenCalledWith(
      {
        key: 'remitter.landing.meta_title',
        fallback: 'Remittance Agent Program',
      },
      expect.objectContaining({
        key: 'remitter.landing.meta_description',
      })
    );
    expect(meta.title).toBe('Remittance Agent Program');
  });

  it('passes translated copy and localized step numbers without a live apply link', async () => {
    const element = await RemitterProgramPage();
    expect(element.props.applyHref).toBeUndefined();
    expect(element.props.stepNumbers).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(element.props.text.heroTitle).toBe('remitter.landing.hero_title');
    expect(element.props.text.feeRange).toBe('remitter.landing.fee_range');
    expect(element.props.text.steps).toHaveLength(6);
  });
});
