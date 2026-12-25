/**
 * Asking for the alert dialog from outside a chart.
 *
 * The toolbar above the two stacked charts belongs to neither of them. It asks
 * here, and the layer whose drawing is selected opens the dialog, the same way
 * it opens its style editor (`styleEditRequest`).
 *
 * @module components/charts/drawing/alertRequest
 */

const EVENT = 'drawing:add-alert';

export function requestAddAlert(): void {
  window.dispatchEvent(new Event(EVENT));
}

/** Returns the function that stops listening. */
export function onAddAlertRequest(handler: () => void): () => void {
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
