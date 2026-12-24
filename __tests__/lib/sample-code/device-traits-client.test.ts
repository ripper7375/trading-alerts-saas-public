/**
 * The browser side of the sample link check: exactly the listed traits, hashed
 * with SHA-256, and nothing drawn on a canvas.
 *
 * @module __tests__/lib/sample-code/device-traits-client.test
 */

import { webcrypto } from 'crypto';

import { deviceTraitsDigest } from '@/lib/sample-code/device-traits-client';

interface Traits {
  timeZone: string;
  languages: string[];
  width: number;
  height: number;
  pixelRatio: number;
  colorDepth: number;
  cores: number;
  memory: number;
  platform: string;
  touchPoints: number;
  renderer: string;
}

const BASE: Traits = {
  timeZone: 'Asia/Bangkok',
  languages: ['th-TH', 'th', 'en-US'],
  width: 1920,
  height: 1080,
  pixelRatio: 1.25,
  colorDepth: 24,
  cores: 8,
  memory: 8,
  platform: 'Win32',
  touchPoints: 0,
  renderer: 'ANGLE (Intel, Intel(R) UHD Graphics)',
};

const UNMASKED = 0x9246;
const RENDERER = 0x1f01;
const canvasCalls = {
  getContext: jest.fn(),
  toDataURL: jest.fn(),
  loseContext: jest.fn(),
};

const define = (target: object, name: string, value: unknown): void => {
  Object.defineProperty(target, name, { configurable: true, get: () => value });
};

/** Puts one computer in front of the module. */
function present(
  over: Partial<Traits> = {},
  { webgl = true, masked = true }: { webgl?: boolean; masked?: boolean } = {}
): void {
  const t = { ...BASE, ...over };
  jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
    timeZone: t.timeZone,
  } as Intl.ResolvedDateTimeFormatOptions);
  define(window.navigator, 'languages', t.languages);
  define(window.navigator, 'language', t.languages[0]);
  define(window.navigator, 'hardwareConcurrency', t.cores);
  define(window.navigator, 'deviceMemory', t.memory);
  define(window.navigator, 'platform', t.platform);
  define(window.navigator, 'maxTouchPoints', t.touchPoints);
  define(window.screen, 'width', t.width);
  define(window.screen, 'height', t.height);
  define(window.screen, 'colorDepth', t.colorDepth);
  define(window, 'devicePixelRatio', t.pixelRatio);

  const gl = {
    RENDERER,
    getParameter: (name: number) => {
      if (name === UNMASKED) return t.renderer;
      return masked ? 'WebKit WebGL' : t.renderer;
    },
    getExtension: (name: string) => {
      if (name === 'WEBGL_debug_renderer_info') {
        return { UNMASKED_RENDERER_WEBGL: UNMASKED };
      }
      return { loseContext: canvasCalls.loseContext };
    },
  };
  canvasCalls.getContext.mockImplementation((kind: string) =>
    webgl && kind === 'webgl' ? gl : null
  );
  HTMLCanvasElement.prototype.getContext =
    canvasCalls.getContext as unknown as HTMLCanvasElement['getContext'];
  HTMLCanvasElement.prototype.toDataURL = canvasCalls.toDataURL;
}

const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
const realCrypto = globalThis.crypto;

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: webcrypto,
  });
  present();
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toDataURL = realToDataURL;
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: realCrypto,
  });
});

describe('deviceTraitsDigest', () => {
  it('answers 64 hex characters, the same every time', async () => {
    const digest = await deviceTraitsDigest();
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(await deviceTraitsDigest()).toBe(digest);
  });

  it.each<[string, Partial<Traits>]>([
    ['the time zone', { timeZone: 'Europe/Berlin' }],
    ['the language', { languages: ['en-GB'] }],
    ['the screen width', { width: 2560 }],
    ['the screen height', { height: 1440 }],
    ['the pixel ratio', { pixelRatio: 2 }],
    ['the colour depth', { colorDepth: 30 }],
    ['the CPU count', { cores: 12 }],
    ['the memory bucket', { memory: 4 }],
    ['the platform', { platform: 'MacIntel' }],
    ['the touch points', { touchPoints: 10 }],
    ['the graphics renderer', { renderer: 'Apple M3' }],
  ])('includes %s', async (_label, over) => {
    const before = await deviceTraitsDigest();
    present(over);
    expect(await deviceTraitsDigest()).not.toBe(before);
  });

  // less is read, and the value is steadier
  it('reads the first language only', async () => {
    const before = await deviceTraitsDigest();
    present({ languages: ['th-TH'] });
    expect(await deviceTraitsDigest()).toBe(before);
  });

  it('reads the renderer where the browser gives it unmasked', async () => {
    const before = await deviceTraitsDigest();
    present({}, { masked: false });
    expect(await deviceTraitsDigest()).toBe(before);
  });

  it('does not depend on the window size or the user agent', async () => {
    const before = await deviceTraitsDigest();
    define(window, 'innerWidth', 640);
    define(window.navigator, 'userAgent', 'something else');
    expect(await deviceTraitsDigest()).toBe(before);
  });

  it('asks for WebGL only, draws nothing and frees the context', async () => {
    await deviceTraitsDigest();
    expect(canvasCalls.getContext.mock.calls.map((c) => c[0])).toEqual([
      'webgl',
    ]);
    expect(canvasCalls.toDataURL).not.toHaveBeenCalled();
    expect(canvasCalls.loseContext).toHaveBeenCalledTimes(1);
  });

  it('works without WebGL', async () => {
    present({}, { webgl: false });
    expect(await deviceTraitsDigest()).toMatch(/^[0-9a-f]{64}$/);
  });

  it('answers null where the browser cannot hash', async () => {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: {},
    });
    expect(await deviceTraitsDigest()).toBeNull();
  });

  it('answers null, never throws, when a browser refuses to answer', async () => {
    Object.defineProperty(window.screen, 'width', {
      configurable: true,
      get: () => {
        throw new Error('blocked');
      },
    });
    await expect(deviceTraitsDigest()).resolves.toBeNull();
  });
});
