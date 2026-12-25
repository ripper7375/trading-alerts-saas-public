/**
 * Right-clicking the chart is how a trader saves its picture: it must not place
 * a point of the armed drawing tool on the way.
 */

import { describe, expect, it, jest } from '@jest/globals';

import type { DrawingEngine } from '@/components/charts/drawing/engine/DrawingEngine';
import { PointerController } from '@/components/charts/drawing/engine/PointerController';

function setup(accepts?: (x: number, y: number) => boolean) {
  const element = document.createElement('div');
  const engine = {
    handlePointerDown: jest.fn(),
    handlePointerMove: jest.fn(),
    handlePointerUp: jest.fn(),
    handleEscape: jest.fn(),
    deleteSelected: jest.fn(),
    clearSelection: jest.fn(),
  };
  const controller = new PointerController(
    element,
    engine as unknown as DrawingEngine,
    accepts
  );
  const press = (button: number, at: MouseEventInit = {}): void => {
    element.dispatchEvent(new MouseEvent('pointerdown', { button, ...at }));
  };
  return { element, engine, controller, press };
}

describe('PointerController', () => {
  it('draws with the primary button', () => {
    const { engine, press, controller } = setup();

    press(0, { clientX: 30, clientY: 40 });

    expect(engine.handlePointerDown).toHaveBeenCalledWith(30, 40);
    expect(controller.tookLastPress()).toBe(true);
    controller.destroy();
  });

  it.each([1, 2])('ignores button %s', (button) => {
    const { engine, press, controller } = setup();

    press(button);

    expect(engine.handlePointerDown).not.toHaveBeenCalled();
    expect(controller.tookLastPress()).toBe(false);
    controller.destroy();
  });

  it('leaves to the chart a press it does not accept', () => {
    const { engine, press, controller } = setup((x) => x < 100);

    press(0, { clientX: 30 });
    press(0, { clientX: 300 });

    expect(engine.handlePointerDown).toHaveBeenCalledTimes(1);
    expect(controller.tookLastPress()).toBe(false);
    controller.destroy();
  });

  // Two charts share the toolbar's trash button and the Delete key: a selection
  // left on the other chart would be erased with the one the trader sees.
  it('lets go of the selection on the other chart when one is pressed', () => {
    const upper = setup();
    const lower = setup();

    lower.press(0);

    expect(upper.engine.clearSelection).toHaveBeenCalledTimes(1);
    expect(lower.engine.clearSelection).not.toHaveBeenCalled();
    upper.controller.destroy();
    lower.controller.destroy();
  });

  it('keeps it for a right-click, which saves the picture', () => {
    const upper = setup();
    const lower = setup();

    lower.press(2);

    expect(upper.engine.clearSelection).not.toHaveBeenCalled();
    upper.controller.destroy();
    lower.controller.destroy();
  });

  it('leaves alone a chart that has been removed', () => {
    const removed = setup();
    removed.controller.destroy();
    const shown = setup();

    shown.press(0);

    expect(removed.engine.clearSelection).not.toHaveBeenCalled();
    shown.controller.destroy();
  });

  it('ends a drag released outside the chart', () => {
    const { engine, controller } = setup();

    window.dispatchEvent(new MouseEvent('pointerup'));

    expect(engine.handlePointerUp).toHaveBeenCalledTimes(1);
    controller.destroy();
  });

  it.each(['input', 'textarea'])('leaves the keys typed into a %s', (tag) => {
    const { engine, controller } = setup();
    const field = document.body.appendChild(document.createElement(tag));

    for (const key of ['Backspace', 'Delete', 'Escape']) {
      field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    }

    expect(engine.deleteSelected).not.toHaveBeenCalled();
    expect(engine.handleEscape).not.toHaveBeenCalled();
    field.remove();
    controller.destroy();
  });

  it.each(['dialog', 'alertdialog', 'listbox', 'menu'])(
    'leaves the keys pressed in a %s open over the chart',
    (role) => {
      const { engine, controller } = setup();
      const surface = document.body.appendChild(document.createElement('div'));
      surface.setAttribute('role', role);
      const button = surface.appendChild(document.createElement('button'));

      for (const key of ['Backspace', 'Delete', 'Escape']) {
        button.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true })
        );
      }

      expect(engine.deleteSelected).not.toHaveBeenCalled();
      expect(engine.handleEscape).not.toHaveBeenCalled();
      surface.remove();
      controller.destroy();
    }
  );

  it('still deletes when the chart itself is inside the dialog', () => {
    const { element, engine, controller } = setup();
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    dialog.appendChild(element);
    const button = dialog.appendChild(document.createElement('button'));

    button.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Delete', bubbles: true })
    );

    expect(engine.deleteSelected).toHaveBeenCalledTimes(1);
    dialog.remove();
    controller.destroy();
  });

  it('stops listening once destroyed', () => {
    const { engine, press, controller } = setup();

    controller.destroy();
    press(0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));

    expect(engine.handlePointerDown).not.toHaveBeenCalled();
    expect(engine.deleteSelected).not.toHaveBeenCalled();
  });
});
