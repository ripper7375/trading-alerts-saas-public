/**
 * The chart's right-click menu and the share dialog it opens.
 */

import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { ChartImageMenu } from '@/components/charts/chart-image-menu';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string) => fallback,
  }),
  Translated: ({ fallback }: { fallback: string }) => fallback,
}));

const picture = new Blob(['png'], { type: 'image/png' });
const write = jest.fn<Promise<void>, [unknown[]]>();
const onClose = jest.fn();
let downloads: string[] = [];

const define = (target: object, name: string, value: unknown): void => {
  Object.defineProperty(target, name, { configurable: true, value });
};

beforeEach(() => {
  write.mockReset();
  write.mockResolvedValue(undefined);
  onClose.mockClear();
  downloads = [];
  define(navigator, 'clipboard', { write });
  define(globalThis, 'ClipboardItem', class {});
  define(URL, 'createObjectURL', () => 'blob:chart');
  define(URL, 'revokeObjectURL', () => {});
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    downloads.push(this.download);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  delete (globalThis as { ClipboardItem?: unknown }).ClipboardItem;
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { canShare?: unknown }).canShare;
});

function open(): void {
  const image = document.createElement('canvas');
  image.toBlob = (callback) => callback(picture);
  render(
    <ChartImageMenu
      request={{ x: 40, y: 60, image }}
      onClose={onClose}
      symbol="XAUUSD"
      timeframe="M15"
    />
  );
}

/** Opens the dialog from the menu and waits for its picture. */
async function openDialog(): Promise<void> {
  open();
  fireEvent.click(
    screen.getByRole('menuitem', { name: 'Share image to social media' })
  );
  await screen.findByRole('img', { name: 'XAUUSD M15' });
}

describe('ChartImageMenu', () => {
  it('offers to save, copy and share the picture', () => {
    open();

    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual(['Save image', 'Copy image', 'Share image to social media']);
  });

  it('saves the picture as a file', async () => {
    open();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Save image' }));

    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0]).toMatch(/^davintrade-XAUUSD-M15-\d{8}-\d{4}\.png$/);
  });

  it('copies the picture without a dialog', async () => {
    open();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy image' }));

    await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says so, and offers the file, when the copy fails', async () => {
    write.mockRejectedValue(new Error('denied'));
    open();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy image' }));

    expect(
      await screen.findByText(
        'Your browser could not copy the picture. Download it instead.'
      )
    ).not.toBeNull();
  });
});

describe('the share button on the chart', () => {
  const renderButton = (takePicture?: () => HTMLCanvasElement | null) =>
    render(
      <ChartImageMenu
        request={null}
        onClose={onClose}
        takePicture={takePicture}
        symbol="XAUUSD"
        timeframe="M5"
      />
    );

  it('opens the dialog at once, with a picture taken at the press', async () => {
    const image = document.createElement('canvas');
    image.toBlob = (callback) => callback(picture);
    const takePicture = jest.fn<HTMLCanvasElement, []>(() => image);
    renderButton(takePicture);
    expect(takePicture).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Share chart image (M5)' })
    );

    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog')).not.toBeNull();
    await screen.findByRole('img', { name: 'XAUUSD M5' });
    expect(takePicture).toHaveBeenCalledTimes(1);
  });

  it('is not there without a picture to take', () => {
    renderButton();

    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the share dialog', () => {
  it('lists the platforms under the picture', async () => {
    await openDialog();

    for (const name of ['Facebook', 'Instagram', 'X (Twitter)', 'LinkedIn']) {
      expect(screen.getByRole('button', { name })).not.toBeNull();
    }
    // no share sheet in this browser
    expect(
      screen.queryByRole('button', {
        name: 'Share with an app on this device',
      })
    ).toBeNull();
  });

  it('copies the picture for a platform and links to it', async () => {
    await openDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Facebook' }));

    const link = await screen.findByRole('link', { name: 'Open Facebook' });
    expect(link.getAttribute('href')).toBe('https://www.facebook.com/');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(write).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Picture copied.')).not.toBeNull();
    expect(screen.getByText(/press Ctrl\+V where you write/)).not.toBeNull();
    expect(downloads).toHaveLength(0);
  });

  it('downloads the picture for a platform that takes only a file', async () => {
    await openDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Instagram' }));

    expect(downloads).toHaveLength(1);
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByText('Picture downloaded.')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Open Instagram' })).not.toBeNull();
  });

  it('has no page to open for LINE', async () => {
    await openDialog();

    fireEvent.click(screen.getByRole('button', { name: 'LINE' }));

    expect(await screen.findByText(/^Open LINE, then press/)).not.toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('turns to the file when the copy fails, also after downloading it', async () => {
    write.mockRejectedValue(new Error('denied'));
    await openDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Facebook' }));
    await screen.findByText(/choose the downloaded picture/);
    fireEvent.click(screen.getByRole('button', { name: 'Save image' }));

    expect(downloads).toHaveLength(1);
    expect(screen.getByText(/choose the downloaded picture/)).not.toBeNull();
  });

  it('hands the file to the share sheet where there is one', async () => {
    const share = jest.fn<Promise<void>, [ShareData]>();
    share.mockResolvedValue(undefined);
    define(navigator, 'share', share);
    define(navigator, 'canShare', () => true);
    await openDialog();

    fireEvent.click(
      screen.getByRole('button', { name: 'Share with an app on this device' })
    );

    expect(share).toHaveBeenCalledTimes(1);
    const data = share.mock.calls[0]?.[0];
    expect(data?.files?.[0]?.type).toBe('image/png');
    expect(data?.text).toBe(
      `XAUUSD M15 · DavinTrade ${window.location.origin}`
    );
  });
});
