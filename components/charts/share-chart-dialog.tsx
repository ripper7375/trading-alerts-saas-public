'use client';

/**
 * Sharing a picture of the chart. Where the device has a share sheet that takes
 * files, one press hands it the picture. Otherwise, or as well, the trader
 * picks a platform: the picture goes to the clipboard (or to a file, where the
 * platform takes only that) and a link opens the platform to post it from.
 *
 * @module components/charts/share-chart-dialog
 */

import {
  AtSign,
  Copy,
  Download,
  ExternalLink,
  Gamepad2,
  Instagram,
  Phone,
  Send,
  Share2,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  SHARE_PLATFORMS,
  canShareFile,
  canvasToPng,
  chartFileName,
  copyImage,
  downloadImage,
  shareText,
  type SharePlatform,
  type SharePlatformId,
} from '@/lib/charts/chart-share';
import { useLocale } from '@/lib/context/locale-context';
import { cn } from '@/lib/utils';

export type ShareStatus = 'copied' | 'copy_failed' | 'saved' | 'share_failed';

/** Each platform's mark, on its brand colour. */
const BADGES: Record<SharePlatformId, { mark: ReactNode; className: string }> =
  {
    facebook: {
      mark: <span className="text-lg font-bold">f</span>,
      className: 'bg-[#1877F2]',
    },
    instagram: {
      mark: <Instagram className="h-5 w-5" />,
      className: 'bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF]',
    },
    x: {
      mark: <span className="text-lg font-bold">X</span>,
      className: 'bg-black ring-1 ring-white/20',
    },
    linkedin: {
      mark: <span className="text-sm font-bold">in</span>,
      className: 'bg-[#0A66C2]',
    },
    threads: {
      mark: <AtSign className="h-5 w-5" />,
      className: 'bg-black ring-1 ring-white/20',
    },
    telegram: {
      mark: <Send className="h-5 w-5" />,
      className: 'bg-[#229ED9]',
    },
    whatsapp: {
      mark: <Phone className="h-5 w-5" />,
      className: 'bg-[#25D366]',
    },
    line: {
      mark: <span className="text-[10px] font-bold">LINE</span>,
      className: 'bg-[#06C755]',
    },
    discord: {
      mark: <Gamepad2 className="h-5 w-5" />,
      className: 'bg-[#5865F2]',
    },
    reddit: {
      mark: <span className="text-sm font-bold">r/</span>,
      className: 'bg-[#FF4500]',
    },
  };

/** What the trader presses to paste, on this kind of device. */
function pasteKeys(): string {
  return /Mac/.test(navigator.userAgent) ? '⌘V' : 'Ctrl+V';
}

export interface ShareChartDialogProps {
  image: HTMLCanvasElement;
  initialStatus?: ShareStatus | null;
  symbol: string;
  timeframe: string;
  onClose: () => void;
}

export function ShareChartDialog({
  image,
  initialStatus = null,
  symbol,
  timeframe,
  onClose,
}: ShareChartDialogProps): React.JSX.Element {
  const { t } = useLocale();
  const [picture, setPicture] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [fileName] = useState(() => chartFileName(symbol, timeframe));
  const [platform, setPlatform] = useState<SharePlatform | null>(null);
  const [status, setStatus] = useState<ShareStatus | null>(initialStatus);
  // outlives the status: after a failed copy the file is the way, whatever is
  // pressed next
  const [copyFailed, setCopyFailed] = useState(initialStatus === 'copy_failed');

  // encoded once, ahead of the clicks: they must act at once
  useEffect(() => {
    let cancelled = false;
    let address: string | null = null;
    void canvasToPng(image).then((encoded) => {
      if (cancelled) return;
      address = URL.createObjectURL(encoded);
      setPicture(encoded);
      setPreview(address);
    });
    return () => {
      cancelled = true;
      if (address) URL.revokeObjectURL(address);
    };
  }, [image]);

  const file = picture
    ? new File([picture], fileName, { type: 'image/png' })
    : null;
  const deviceShare = file !== null && canShareFile(file);
  const text = shareText(symbol, timeframe, window.location.origin);

  const shareOnDevice = (): void => {
    if (!file) return;
    setStatus(null);
    navigator.share({ files: [file], text }).catch((error: unknown) => {
      // closing the sheet is not a failure
      if ((error as Error | null)?.name !== 'AbortError') {
        setStatus('share_failed');
      }
    });
  };

  const save = (): void => {
    if (!picture) return;
    downloadImage(picture, fileName);
    setStatus('saved');
  };

  const copy = (): void => {
    if (!picture) return;
    void copyImage(picture).then((copied) => {
      setCopyFailed(!copied);
      setStatus(copied ? 'copied' : 'copy_failed');
    });
  };

  const pick = (picked: SharePlatform): void => {
    setPlatform(picked);
    setStatus(null);
    if (picked.method === 'upload') save();
    else copy();
  };

  const statusText: Record<ShareStatus, string> = {
    copied: t('charts.share.copied', 'Picture copied.'),
    copy_failed: t(
      'charts.share.copy_failed',
      'Your browser could not copy the picture. Download it instead.'
    ),
    saved: t('charts.share.saved', 'Picture downloaded.'),
    share_failed: t(
      'charts.share.share_failed',
      'Sharing did not work. Choose a platform below.'
    ),
  };

  const nextStep = (picked: SharePlatform): string => {
    const template =
      picked.method === 'upload' || copyFailed
        ? t(
            'charts.share.upload_step',
            'Open {platform}, start a new post and choose the downloaded picture.'
          )
        : window.matchMedia?.('(pointer: coarse)').matches
          ? t(
              'charts.share.paste_step_touch',
              'Open {platform}, then press and hold where you write and choose Paste.'
            )
          : t(
              'charts.share.paste_step',
              'Open {platform}, then press {keys} where you write to paste the picture.'
            );
    return template
      .replace('{platform}', picked.name)
      .replace('{keys}', pasteKeys());
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {t('charts.share.title', 'Share chart image')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'charts.share.description',
              'The picture is your chart as it looks right now.'
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-32 items-center justify-center overflow-hidden rounded-md border bg-muted">
          {preview && (
            // a picture made here, in memory: there is nothing for next/image to fetch
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={preview}
              alt={`${symbol} ${timeframe}`}
              className="max-h-56 w-full object-contain"
            />
          )}
        </div>

        {deviceShare && (
          <div className="space-y-1">
            <Button type="button" className="w-full" onClick={shareOnDevice}>
              <Share2 className="mr-2 h-4 w-4" />
              {t('charts.share.device', 'Share with an app on this device')}
            </Button>
            <p className="text-center text-xs text-muted-foreground">
              {t(
                'charts.share.device_hint',
                'The picture goes with it, with nothing to save.'
              )}
            </p>
          </div>
        )}

        <div className="space-y-2">
          <p className="text-sm font-medium">
            {t('charts.share.choose', 'Choose where to post')}
          </p>
          <div className="grid grid-cols-5 gap-2">
            {SHARE_PLATFORMS.map((option) => (
              <button
                key={option.id}
                type="button"
                disabled={!picture}
                aria-pressed={platform?.id === option.id}
                onClick={() => pick(option)}
                className={cn(
                  'flex flex-col items-center gap-1 rounded-md border border-transparent p-2 text-[11px] transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
                  platform?.id === option.id && 'border-primary bg-accent'
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-full text-white',
                    BADGES[option.id].className
                  )}
                >
                  {BADGES[option.id].mark}
                </span>
                <span className="text-center leading-tight">{option.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div role="status" className="space-y-2 empty:hidden">
          {status && (
            <p className="text-sm font-medium">{statusText[status]}</p>
          )}
          {platform && status && (
            <>
              <p className="text-sm text-muted-foreground">
                {nextStep(platform)}
              </p>
              {platform.url && (
                <Button asChild className="w-full">
                  <a
                    href={platform.url(text)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="mr-2 h-4 w-4" />
                    {t('charts.share.open', 'Open {platform}').replace(
                      '{platform}',
                      platform.name
                    )}
                  </a>
                </Button>
              )}
            </>
          )}
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            disabled={!picture}
            onClick={copy}
          >
            <Copy className="mr-2 h-4 w-4" />
            {t('charts.share.menu_copy', 'Copy image')}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="flex-1"
            disabled={!picture}
            onClick={save}
          >
            <Download className="mr-2 h-4 w-4" />
            {t('charts.share.menu_save', 'Save image')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
