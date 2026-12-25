/**
 * Getting the chart picture (`lib/charts/chart-image`) off the page: onto the
 * clipboard, into a file, into the device's share sheet, or on to a social
 * platform.
 *
 * No platform takes a picture through a share link: their links carry only an
 * address and some text. The picture therefore travels by the share sheet, or
 * by the clipboard or a file and the platform's own post box. Nothing is
 * uploaded to us.
 *
 * @module lib/charts/chart-share
 */

export type SharePlatformId =
  | 'facebook'
  | 'instagram'
  | 'x'
  | 'linkedin'
  | 'threads'
  | 'telegram'
  | 'whatsapp'
  | 'line'
  | 'discord'
  | 'reddit';

export interface SharePlatform {
  id: SharePlatformId;
  /** The brand's own name, the same in every language. */
  name: string;
  /** `paste`: its post box takes a picture from the clipboard. `upload`: a file. */
  method: 'paste' | 'upload';
  /** The page to post from; null where there is none to open (the LINE app). */
  url: ((text: string) => string) | null;
}

export const SHARE_PLATFORMS: readonly SharePlatform[] = [
  {
    id: 'facebook',
    name: 'Facebook',
    method: 'paste',
    url: () => 'https://www.facebook.com/',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    method: 'upload',
    url: () => 'https://www.instagram.com/',
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    method: 'paste',
    url: (text) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`,
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    method: 'paste',
    url: (text) =>
      `https://www.linkedin.com/feed/?shareActive=true&text=${encodeURIComponent(text)}`,
  },
  {
    id: 'threads',
    name: 'Threads',
    method: 'paste',
    url: (text) =>
      `https://www.threads.com/intent/post?text=${encodeURIComponent(text)}`,
  },
  {
    id: 'telegram',
    name: 'Telegram',
    method: 'paste',
    url: () => 'https://web.telegram.org/',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    method: 'paste',
    url: () => 'https://web.whatsapp.com/',
  },
  { id: 'line', name: 'LINE', method: 'paste', url: null },
  {
    id: 'discord',
    name: 'Discord',
    method: 'paste',
    url: () => 'https://discord.com/channels/@me',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    method: 'upload',
    url: (text) =>
      `https://www.reddit.com/submit?type=IMAGE&title=${encodeURIComponent(text)}`,
  },
];

/** The words that go with the picture where a platform takes words. */
export function shareText(
  symbol: string,
  timeframe: string,
  siteUrl: string
): string {
  return `${symbol} ${timeframe} · DavinTrade ${siteUrl}`;
}

/** `davintrade-XAUUSD-M15-20261225-1430.png`, in the trader's own time. */
export function chartFileName(
  symbol: string,
  timeframe: string,
  at: Date = new Date()
): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  const day = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}`;
  const time = `${two(at.getHours())}${two(at.getMinutes())}`;
  return `davintrade-${symbol}-${timeframe}-${day}-${time}.png`;
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('The chart picture could not be encoded'));
    }, 'image/png');
  });
}

/**
 * Puts the picture on the clipboard; false where the browser will not. Call it
 * straight from the click: the picture may still be a promise, which is what
 * lets Safari accept the write.
 */
export async function copyImage(
  picture: Blob | Promise<Blob>
): Promise<boolean> {
  try {
    if (typeof ClipboardItem === 'undefined') return false;
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': picture }),
    ]);
    return true;
  } catch {
    return false;
  }
}

export function downloadImage(picture: Blob, fileName: string): void {
  const url = URL.createObjectURL(picture);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // the browser reads the address after the click returns
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Whether the device's share sheet takes this file. */
export function canShareFile(file: File): boolean {
  return (
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  );
}
