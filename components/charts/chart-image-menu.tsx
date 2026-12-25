'use client';

/**
 * Getting a picture of one chart. A right-click gives a menu (save, copy, share
 * on social media) in place of the browser's (`use-chart-snapshot`); a button
 * on the chart opens the share dialog at once, for where there is no
 * right-click (Safari on iPhone opens no menu on a long press).
 *
 * @module components/charts/chart-image-menu
 */

import { Copy, Download, Share2 } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';

import { ShareChartDialog, type ShareStatus } from './share-chart-dialog';
import type { ChartMenuRequest } from './use-chart-snapshot';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  canvasToPng,
  chartFileName,
  copyImage,
  downloadImage,
} from '@/lib/charts/chart-share';
import { useLocale } from '@/lib/context/locale-context';

export interface ChartImageMenuProps {
  /** Set while the menu is asked for. */
  request: ChartMenuRequest | null;
  onClose: () => void;
  /** Given once the chart has something to show: the share button appears. */
  takePicture?: () => HTMLCanvasElement | null;
  symbol: string;
  timeframe: string;
}

export function ChartImageMenu({
  request,
  onClose,
  takePicture,
  symbol,
  timeframe,
}: ChartImageMenuProps): React.JSX.Element {
  const { t } = useLocale();
  // the picture the dialog shows, and what it opens with
  const [shared, setShared] = useState<{
    image: HTMLCanvasElement;
    status: ShareStatus | null;
  } | null>(null);

  const save = (image: HTMLCanvasElement): void => {
    void canvasToPng(image).then((picture) =>
      downloadImage(picture, chartFileName(symbol, timeframe))
    );
  };

  const copy = (image: HTMLCanvasElement): void => {
    // started in the click itself, which Safari asks of a clipboard write
    void copyImage(canvasToPng(image)).then((copied) => {
      // the menu has no room to say so: the dialog does, and offers the file
      if (!copied) setShared({ image, status: 'copy_failed' });
    });
  };

  const share = (): void => {
    const image = takePicture?.();
    if (image) setShared({ image, status: null });
  };

  // two charts share a screen: the name says which one this button is on
  const buttonName = `${t('charts.share.title', 'Share chart image')} (${timeframe})`;

  return (
    <>
      {takePicture && (
        <button
          type="button"
          onClick={share}
          aria-label={buttonName}
          title={buttonName}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/60 bg-card/80 text-muted-foreground backdrop-blur-sm transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Share2 className="h-3.5 w-3.5" />
        </button>
      )}

      {request && (
        <DropdownMenu
          open
          modal={false}
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
        >
          {/* a point under the pointer for the menu to hang from. On the body:
              a transformed pane would move a fixed element with it */}
          {createPortal(
            <DropdownMenuTrigger asChild>
              <span
                aria-hidden="true"
                tabIndex={-1}
                style={{
                  position: 'fixed',
                  left: request.x,
                  top: request.y,
                  width: 0,
                  height: 0,
                }}
              />
            </DropdownMenuTrigger>,
            document.body
          )}
          <DropdownMenuContent
            align="start"
            sideOffset={0}
            className="min-w-56"
            // nothing to give the focus back to, and the dialog takes it
            onCloseAutoFocus={(event) => event.preventDefault()}
            onContextMenu={(event) => event.preventDefault()}
          >
            <DropdownMenuItem onSelect={() => save(request.image)}>
              <Download />
              {t('charts.share.menu_save', 'Save image')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copy(request.image)}>
              <Copy />
              {t('charts.share.menu_copy', 'Copy image')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => setShared({ image: request.image, status: null })}
            >
              <Share2 />
              {t('charts.share.menu_share', 'Share image to social media')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {shared && (
        <ShareChartDialog
          image={shared.image}
          initialStatus={shared.status}
          symbol={symbol}
          timeframe={timeframe}
          onClose={() => setShared(null)}
        />
      )}
    </>
  );
}
