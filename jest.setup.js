// Jest setup file for Next.js 15 with TypeScript
// This file runs before each test file

// Polyfill TextEncoder/TextDecoder for jsdom environment
// Required by packages like resend and @react-email/render
import { TextEncoder, TextDecoder } from 'util';
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder;

// jsdom has no window.matchMedia. The default theme is 'system', which asks it
// whether the device prefers dark; this answers 'no' (a light device) so a test
// that sets no theme renders light, as it did when the default was 'light'. A
// test that needs dark or a change event installs its own stub.
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

// Polyfill Web Streams API for jsdom environment
// Required by undici and other packages that use Web Streams
// Note: stream/web is available in Node.js 16.5+ but not exposed to jsdom by default
if (typeof global.ReadableStream === 'undefined') {
  const {
    ReadableStream,
    WritableStream,
    TransformStream,
  } = require('stream/web');
  global.ReadableStream = ReadableStream;
  global.WritableStream = WritableStream;
  global.TransformStream = TransformStream;
}

// Polyfill Web API globals (Request, Response, Headers, etc.) for jsdom environment
// Required by next/server and other packages that use Web APIs
// Note: These are available in Node.js 18+ but not exposed to jsdom by default
if (typeof global.Request === 'undefined') {
  try {
    // Try to use native Node.js undici (Node 18+)
    const {
      Request,
      Response,
      Headers,
      fetch,
      FormData,
    } = require('node:undici');
    global.Request = Request;
    global.Response = Response;
    global.Headers = Headers;
    global.fetch = fetch;
    global.FormData = FormData;
  } catch (e) {
    // Fallback: use undici package if node:undici is not available
    const { Request, Response, Headers, fetch, FormData } = require('undici');
    global.Request = Request;
    global.Response = Response;
    global.Headers = Headers;
    global.fetch = fetch;
    global.FormData = FormData;
  }
}

// Polyfill ResizeObserver for jsdom environment
// jsdom does not implement it; Radix UI primitives that measure their own
// size (e.g. Slider, introduced Session 9-7a) call it on mount and throw
// "ResizeObserver is not defined" without this stub.
if (typeof global.ResizeObserver === 'undefined') {
  global.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// Extend Jest matchers with @testing-library/jest-dom
import '@testing-library/jest-dom';

// Optional: Set timeout for all tests
jest.setTimeout(30000);

// Mock environment variables for testing
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.NEXTAUTH_SECRET = 'test-secret';
process.env.NEXTAUTH_URL = 'http://localhost:3000';
process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_mock';
process.env.MT5_API_URL = 'http://localhost:5000';
process.env.CRON_SECRET = 'test-cron-secret';
process.env.REDIS_URL = 'redis://localhost:6379';
process.env.POSTGRESQL_URI =
  'postgresql://test:test@localhost:5432/test_trading';

// ============================================================================
// Global Mocks for ESM Modules
// ============================================================================
// Mock next-auth to prevent ESM parsing issues in Jest
// These mocks are applied globally so they're available before any test imports

jest.mock('next-auth', () => ({
  __esModule: true,
  default: jest.fn(),
  getServerSession: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('next-auth/next', () => ({
  __esModule: true,
  default: jest.fn(),
  getServerSession: jest.fn(() => Promise.resolve(null)),
}));

jest.mock('@auth/prisma-adapter', () => ({
  __esModule: true,
  PrismaAdapter: jest.fn(() => ({})),
}));

// Shared USD rate table in Redis (lib/fx/shared-rate-store.ts): no Redis in
// tests, so suites that run the real rate module (see below) see an
// empty store and go to the (mocked) rate API. Suites that test the store
// opt out with jest.unmock('@/lib/fx/shared-rate-store').
jest.mock('@/lib/fx/shared-rate-store', () => {
  const actual = jest.requireActual('@/lib/fx/shared-rate-store');
  return {
    __esModule: true,
    ...actual,
    readSharedUsdRates: jest.fn(() => Promise.resolve(null)),
    writeSharedUsdRates: jest.fn(() => Promise.resolve()),
  };
});

// Live USD rates (lib/fx/usd-rates.ts): no network in tests. The root layout,
// server pages and dLocal all read this module; by default they get the fixed
// rates, exactly as when the rate API is unreachable. Suites that test the
// rate logic itself opt out with jest.unmock('@/lib/fx/usd-rates').
jest.mock('@/lib/fx/usd-rates', () => {
  const { CURRENCY_USD_RATES } = jest.requireActual('@/lib/country-config');
  const fetchedAt = '2026-01-01T00:00:00.000Z';
  return {
    __esModule: true,
    USD_RATES_URL: 'https://api.exchangerate-api.com/v4/latest/USD',
    USD_RATES_TTL_MS: 60 * 60 * 1000,
    getUsdRateTable: jest.fn(() =>
      Promise.resolve({ rates: {}, source: 'fallback', fetchedAt })
    ),
    getDisplayUsdRates: jest.fn(() =>
      Promise.resolve({
        rates: { ...CURRENCY_USD_RATES },
        source: 'fallback',
        fetchedAt,
      })
    ),
    clearUsdRateCache: jest.fn(),
  };
});

// Mock Next.js router (if needed in tests)
// jest.mock('next/navigation', () => ({
//   useRouter: () => ({
//     push: jest.fn(),
//     replace: jest.fn(),
//     prefetch: jest.fn(),
//     back: jest.fn(),
//     forward: jest.fn(),
//     refresh: jest.fn(),
//   }),
//   useSearchParams: () => ({}),
//   usePathname: () => '/',
// }));

// Mock Next.js image component (if needed in tests)
// jest.mock('next/image', () => ({
//   __esModule: true,
//   default: (props) => {
//     return <img {...props} />;
//   },
// }));

// Global test utilities can be added here
global.testUtils = {
  // Add any custom test utilities here
};

// Suppress console warnings in tests (optional)
// console.warn = jest.fn();

// The currency index entrances are closed in production by default; the suites
// written for those screens run with them open. The closed state has its own
// suite (__tests__/lib/features/currency-index-entry.test.tsx).
process.env.NEXT_PUBLIC_CURRENCY_INDEX_ENTRY_ENABLED = 'true';

// A session read asks Redis for the ban gate (lib/auth/user-active.ts). A suite that does not mock
// Redis gets the real client, which keeps reconnecting to the server that is not there and would
// keep a single-file run from ever exiting. `lib/redis/client` leaves the client on globalThis
// outside production: close it when the file is done.
afterAll(() => {
  globalThis.redisClient?.disconnect?.();
});
