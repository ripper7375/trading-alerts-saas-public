/**
 * @jest-environment node
 *
 * The /dev previews answer 404 in a production build, so the engine fixtures
 * they read from disk are not traced into the deployment
 * (`outputFileTracingExcludes` in `next.config.js`). Traced, they added 3.5 MB
 * to the function that serves every page (2026-12-27).
 */
import fs from 'fs';
import path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const FIXTURES = 'davintrade-stack-d-and-e';

const nextConfig = require('../../next.config.js') as {
  outputFileTracingExcludes?: Record<string, string[]>;
};

const read = (...parts: string[]): string =>
  fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

const previews = fs
  .readdirSync(path.join(ROOT, 'app', 'dev'))
  .filter((name) => {
    const world = path.join(ROOT, 'app', 'dev', name, 'world.ts');
    return (
      fs.existsSync(world) && fs.readFileSync(world, 'utf8').includes(FIXTURES)
    );
  });

describe('engine fixtures of the /dev previews', () => {
  it('are left out of the deployed trace', () => {
    expect(previews.length).toBeGreaterThan(0);
    expect(nextConfig.outputFileTracingExcludes?.['/dev/**']).toContain(
      `./${FIXTURES}/**`
    );
  });

  // Leaving them out is safe only while the preview cannot run in production.
  it.each(previews)('are not needed by /dev/%s in production', (name) => {
    expect(read('app', 'dev', name, 'page.tsx')).toContain(
      "if (process.env.NODE_ENV === 'production') notFound();"
    );
  });
});
