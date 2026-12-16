/**
 * WS-23 (D-25): watches the page's own `/api/` requests for a 401, the sign that
 * its session is gone. It only observes: the caller gets the same response,
 * unread, and its own 401 handling runs as before.
 */

const REFRESH_PROBE_PATH = '/api/auth/token-refresh';

/** The path of a same-origin `/api/` request, or null for anything else. */
function ownApiPath(input: Parameters<typeof fetch>[0]): string | null {
  const href =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const url = new URL(href, window.location.href);
  return url.origin === window.location.origin &&
    url.pathname.startsWith('/api/')
    ? url.pathname
    : null;
}

/**
 * `TokenRefreshProvider` probes every 14 minutes, and an account without a
 * refresh cookie is always answered 401 `NO_REFRESH_TOKEN`: nothing has ended.
 */
async function isRefreshNoOp(
  path: string,
  response: Response
): Promise<boolean> {
  if (path !== REFRESH_PROBE_PATH) return false;
  try {
    const body = (await response.json()) as { error?: unknown } | null;
    return body?.error === 'NO_REFRESH_TOKEN';
  } catch {
    return false;
  }
}

/**
 * Wraps `window.fetch` until the returned function is called. A wrapper added on
 * top afterwards is left in place, and this one then passes requests through.
 */
export function observeUnauthorizedResponses(
  onUnauthorized: () => void
): () => void {
  const previous = window.fetch;
  let watching = true;

  const inspect = async (path: string, response: Response): Promise<void> => {
    if (await isRefreshNoOp(path, response)) return;
    if (watching) onUnauthorized();
  };

  const observed: typeof fetch = async (...args) => {
    const response = await previous.apply(window, args);
    if (watching && response.status === 401) {
      const path = ownApiPath(args[0]);
      // cloned here, before the caller can read the body
      if (path) void inspect(path, response.clone());
    }
    return response;
  };
  window.fetch = observed;

  return () => {
    watching = false;
    if (window.fetch === observed) window.fetch = previous;
  };
}
