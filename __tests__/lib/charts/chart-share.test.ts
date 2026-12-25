import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import {
  SHARE_PLATFORMS,
  canShareFile,
  chartFileName,
  copyImage,
  downloadImage,
  shareText,
} from '@/lib/charts/chart-share';

const picture = new Blob(['png'], { type: 'image/png' });

const define = (target: object, name: string, value: unknown): void => {
  Object.defineProperty(target, name, { configurable: true, value });
};

afterEach(() => {
  jest.useRealTimers();
  delete (globalThis as { ClipboardItem?: unknown }).ClipboardItem;
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { canShare?: unknown }).canShare;
});

describe('SHARE_PLATFORMS', () => {
  it('offers the four asked for, and others that suit a chart', () => {
    expect(SHARE_PLATFORMS.map((platform) => platform.id)).toEqual([
      'facebook',
      'instagram',
      'x',
      'linkedin',
      'threads',
      'telegram',
      'whatsapp',
      'line',
      'discord',
      'reddit',
    ]);
  });

  it('opens only https pages, with the words encoded where one takes them', () => {
    const words = 'XAUUSD M15 · DavinTrade https://davintrade.app';
    for (const platform of SHARE_PLATFORMS) {
      if (!platform.url) continue;
      const url = new URL(platform.url(words));
      expect(url.protocol).toBe('https:');
      const sent =
        url.searchParams.get('text') ?? url.searchParams.get('title');
      if (sent !== null) expect(sent).toBe(words);
    }
  });
});

describe('shareText and chartFileName', () => {
  it('name the symbol, the timeframe and the site', () => {
    expect(shareText('XAUUSD', 'M15', 'https://davintrade.app')).toBe(
      'XAUUSD M15 · DavinTrade https://davintrade.app'
    );
  });

  it('dates the file in the local time', () => {
    expect(chartFileName('XAUUSD', 'M5', new Date(2026, 0, 3, 4, 5, 6))).toBe(
      'davintrade-XAUUSD-M5-20260103-0405.png'
    );
  });
});

describe('copyImage', () => {
  const write = jest.fn<(items: unknown[]) => Promise<void>>();

  beforeEach(() => {
    write.mockReset();
    write.mockResolvedValue(undefined);
    define(navigator, 'clipboard', { write });
  });

  it('writes the picture to the clipboard', async () => {
    define(
      globalThis,
      'ClipboardItem',
      class {
        constructor(public items: Record<string, unknown>) {}
      }
    );

    await expect(copyImage(picture)).resolves.toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('says no where the browser cannot copy pictures', async () => {
    await expect(copyImage(picture)).resolves.toBe(false);
    expect(write).not.toHaveBeenCalled();
  });

  it('says no when the browser refuses', async () => {
    define(globalThis, 'ClipboardItem', class {});
    write.mockRejectedValue(new Error('denied'));

    await expect(copyImage(picture)).resolves.toBe(false);
  });
});

describe('downloadImage', () => {
  it('saves under the given name and releases the address later', () => {
    jest.useFakeTimers();
    const revoke = jest.fn();
    define(URL, 'createObjectURL', () => 'blob:chart');
    define(URL, 'revokeObjectURL', revoke);
    let saved = '';
    const click = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        saved = `${this.getAttribute('href')} ${this.download}`;
      });

    downloadImage(picture, 'chart.png');

    expect(saved).toBe('blob:chart chart.png');
    expect(document.querySelector('a')).toBeNull();
    expect(revoke).not.toHaveBeenCalled();
    jest.runAllTimers();
    expect(revoke).toHaveBeenCalledWith('blob:chart');
    click.mockRestore();
  });
});

describe('canShareFile', () => {
  const file = new File([picture], 'chart.png', { type: 'image/png' });

  it('is false without a share sheet', () => {
    expect(canShareFile(file)).toBe(false);
  });

  it('is what the browser says for a file', () => {
    define(navigator, 'share', jest.fn());
    define(navigator, 'canShare', () => true);
    expect(canShareFile(file)).toBe(true);

    define(navigator, 'canShare', () => false);
    expect(canShareFile(file)).toBe(false);
  });
});
