/**
 * Browser side of the free sample link check: a SHA-256 of a short list of
 * device characteristics, computed on `/redeem` only for a `FREE-` code and only
 * while the server says the check is collecting. The characteristics themselves
 * never leave the browser.
 *
 * The sign-up and sign-in pages send the same digest while
 * `user_ban.identity_capture` is on (`components/auth/identity-capture.tsx`), so
 * a change to the list reaches both.
 *
 * The list: time zone, first language, screen size and pixel ratio, colour
 * depth, CPU count, memory bucket, platform, touch points and the WebGL renderer
 * name. No canvas drawing, no audio, no font probing, nothing stored.
 *
 * Only the first language is read: it is enough, and steadier than the list.
 *
 * @module lib/sample-code/device-traits-client
 */

/** Changes when the list does, so old and new digests never mix. */
const TRAITS_VERSION = 'v1';

/** What Chrome and Safari answer to `RENDERER` instead of the card's name. */
const MASKED_RENDERER = 'WebKit WebGL';

/** The graphics card's name, or '' where WebGL does not say. Draws nothing. */
function webglRenderer(): string {
  const gl = document.createElement('canvas').getContext('webgl');
  if (!gl) return '';
  let name = String(gl.getParameter(gl.RENDERER) ?? '');
  if (!name || name === MASKED_RENDERER) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) {
      name = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '');
    }
  }
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/** The listed characteristics, in a fixed order. */
function listTraits(): unknown[] {
  const nav = window.navigator as Navigator & { deviceMemory?: number };
  return [
    TRAITS_VERSION,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    nav.languages?.[0] ?? nav.language,
    window.screen.width,
    window.screen.height,
    window.devicePixelRatio,
    window.screen.colorDepth,
    nav.hardwareConcurrency,
    nav.deviceMemory,
    nav.platform,
    nav.maxTouchPoints,
    webglRenderer(),
  ];
}

/** 64 hex characters, or null where the browser cannot say or cannot hash. */
export async function deviceTraitsDigest(): Promise<string | null> {
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(listTraits()));
    const hash = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), (byte) =>
      byte.toString(16).padStart(2, '0')
    ).join('');
  } catch {
    return null;
  }
}
