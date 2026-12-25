/**
 * Asking for the style editor from outside a chart.
 *
 * The toolbar above the two stacked charts belongs to neither of them. It asks
 * here, and the layer whose drawing is selected opens its editor. Only one
 * drawing is selected across the charts (`PointerController`), so only one
 * answers.
 *
 * @module components/charts/drawing/styleEditRequest
 */

const EVENT = 'drawing:edit-style';

export function requestStyleEdit(): void {
  window.dispatchEvent(new Event(EVENT));
}

/** Returns the function that stops listening. */
export function onStyleEditRequest(handler: () => void): () => void {
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
