'use client';

import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface MobileMenuSheetProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the sheet. */
  label: string;
  /** Accessible name of the close button. */
  closeLabel: string;
  /** Mounted only while the sheet is open. */
  children: React.ReactNode;
}

const SHEET_WIDTH = 'min(20rem, 85dvw)';

/**
 * A modal sheet that slides in from the inline-start edge (left in LTR, right in RTL) on a phone.
 *
 * A native modal `<dialog>`: the browser makes the page behind it inert, handles `Escape`, traps and
 * restores focus, and paints the `::backdrop`. A tap on the dimmed area outside the panel and the
 * explicit close button close it as well. The close button takes focus when the sheet opens.
 */
export function MobileMenuSheet({
  open,
  onClose,
  label,
  closeLabel,
  children,
}: MobileMenuSheetProps): React.JSX.Element {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      closeRef.current?.focus();
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-label={label}
      data-testid="mobile-menu-sheet"
      // `Escape` and `dialog.close()` both end in the native `close` event
      onClose={onClose}
      // a press on the dimmed area is on the dialog itself, never on the panel
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-0 h-dvh max-h-none w-dvw max-w-none bg-transparent p-0 text-foreground backdrop:bg-black/60"
    >
      <div className="h-full" style={{ width: SHEET_WIDTH }}>
        {open ? children : null}
      </div>
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label={closeLabel}
        title={closeLabel}
        className="absolute flex h-11 w-11 items-center justify-center rounded-full bg-card text-foreground shadow-lg ring-1 ring-border"
        style={{
          insetInlineStart: `calc(${SHEET_WIDTH} + 0.5rem)`,
          top: 'calc(env(safe-area-inset-top, 0px) + 0.5rem)',
        }}
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
    </dialog>
  );
}
