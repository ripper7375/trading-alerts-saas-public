/**
 * The headers in which the proxy tells an API handler the path and method of its request. The proxy
 * removes whatever the client sent under these names and sets its own. No imports: the proxy uses
 * this file.
 */

export const REQUEST_PATH_HEADER = 'x-request-path';
export const REQUEST_METHOD_HEADER = 'x-request-method';
