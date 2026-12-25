/**
 * PointerController — binds DOM pointer + keyboard events and forwards them (in
 * pane-local pixels) to the DrawingEngine.
 *
 * The pointer events are heard on the chart's own element, where the browser
 * delivers them: the library stacks its canvases above anything laid beside the
 * chart, so a layer of our own never heard a press. The chart keeps every event
 * too (crosshair, wheel zoom); the engine stops the pan itself while it draws
 * or drags.
 *
 * One drawing is selected across all the charts on screen: the toolbar's trash
 * button and the Delete key reach every one of them. Keys pressed in a text
 * field, or in a dialog, list or menu open over the chart, are left to it.
 *
 * Framework-agnostic: created and disposed by DrawingLayer.
 *
 * @module components/charts/drawing/engine/PointerController
 */

import type { DrawingEngine } from './DrawingEngine';

/** Where typing belongs to the field that has the focus. */
const TEXT_ENTRY =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Surfaces that open over the page and have their own use for these keys. */
const OVERLAY =
  '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]';

/** The controllers of the charts on screen. */
const onScreen = new Set<PointerController>();

export class PointerController {
  private readonly element: HTMLElement;
  private readonly engine: DrawingEngine;
  private readonly accepts: (x: number, y: number) => boolean;
  private tookPress = false;

  /**
   * `accepts` says whether a press at these pixels is for the engine; any other
   * press is left to the chart.
   */
  constructor(
    element: HTMLElement,
    engine: DrawingEngine,
    accepts: (x: number, y: number) => boolean = () => true
  ) {
    this.element = element;
    this.engine = engine;
    this.accepts = accepts;
    this.bind();
  }

  /** Whether the latest press went to the engine (its click is not a new one). */
  public tookLastPress(): boolean {
    return this.tookPress;
  }

  private local(e: PointerEvent): { x: number; y: number } {
    const rect = this.element.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.tookPress = false;
    // the other buttons are not for drawing (a right-click opens the menu),
    // and nor is the second finger of a pinch
    if (e.button > 0 || e.isPrimary === false) return;
    for (const other of onScreen) {
      if (other !== this) other.engine.clearSelection();
    }
    const { x, y } = this.local(e);
    if (!this.accepts(x, y)) return;
    this.tookPress = true;
    this.engine.handlePointerDown(x, y);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const { x, y } = this.local(e);
    this.engine.handlePointerMove(x, y);
  };

  private readonly onPointerUp = (): void => {
    this.engine.handlePointerUp();
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof Element) {
      // erasing a chat question must not erase the selected drawing
      if (e.target.closest(TEXT_ENTRY)) return;
      // nor must a key meant for the style editor, for a list it opened, or for
      // the chart's own right-click menu
      const overlay = e.target.closest(OVERLAY);
      if (overlay && !overlay.contains(this.element)) return;
    }
    if (e.key === 'Escape') this.engine.handleEscape();
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      this.engine.deleteSelected();
    }
  };

  private bind(): void {
    onScreen.add(this);
    // capture: the engine stops the pan before the library starts one
    this.element.addEventListener('pointerdown', this.onPointerDown, true);
    this.element.addEventListener('pointermove', this.onPointerMove, true);
    // on the window, so a drag released outside the chart still ends
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
  }

  public destroy(): void {
    onScreen.delete(this);
    this.element.removeEventListener('pointerdown', this.onPointerDown, true);
    this.element.removeEventListener('pointermove', this.onPointerMove, true);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
  }
}
