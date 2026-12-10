// ============================================================================
// Jest Configuration for Trading Alerts SaaS V7
// ============================================================================
// IMPORTANT: This file defines quality gates for testing
// Changes here affect CI/CD pipeline - update shift-left-testing docs if modified

const nextJest = require('next/jest');

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files
  dir: './',
});

// Add any custom config to be passed to Jest
const config = {
  // ============================================================================
  // Test Environment Setup
  // ============================================================================
  // jsdom: Simulates browser environment for React component testing
  testEnvironment: 'jsdom',

  // Setup file runs before each test suite (configures testing-library, etc.)
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],

  // ============================================================================
  // Module Resolution (Matches TypeScript paths)
  // ============================================================================
  // CRITICAL: Must match tsconfig.json paths for @ alias
  // Allows imports like: import { Button } from '@/components/Button'
  //
  // Note: lucide-react ESM icons are mocked because modularizeImports in
  // next.config.js transforms imports to ESM files that Jest can't parse.
  // The mock returns a simple React component for each icon.
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    '^lucide-react/dist/esm/icons/(.*)$':
      '<rootDir>/__mocks__/lucide-react-icon.js',
    // Mock next-auth and related packages to prevent ESM parsing issues.
    // next-auth/react MUST map to its own file, separate from next-auth
    // itself: jest.setup.js does a global jest.mock('next-auth', ...), and
    // Jest's mock registry keys mocks by *resolved file path*. If both
    // specifiers resolved to the same file, that global factory (which has
    // no useSession) would shadow the next-auth/react mock everywhere.
    '^next-auth/react$': '<rootDir>/__mocks__/next-auth-react.js',
    '^next-auth$': '<rootDir>/__mocks__/next-auth.js',
    '^next-auth/(.*)$': '<rootDir>/__mocks__/next-auth.js',
    '^@auth/prisma-adapter$': '<rootDir>/__mocks__/@auth/prisma-adapter.js',
    // Mock lightweight-charts: it ships ESM-only (no "require" export
    // condition), which Jest's CJS resolver can't load even though the
    // package is correctly installed. See __mocks__/lightweight-charts.js.
    '^lightweight-charts$': '<rootDir>/__mocks__/lightweight-charts.js',
    // Same reason (ESM under jsdom's "browser" condition): Vercel Web Analytics
    '^@vercel/analytics/react$':
      '<rootDir>/__mocks__/vercel-analytics-react.js',
  },

  // ============================================================================
  // Test Collection Filters
  // ============================================================================
  // Ignore build outputs, dependencies, and coverage reports
  testPathIgnorePatterns: [
    '<rootDir>/.next/',
    '<rootDir>/node_modules/',
    '<rootDir>/coverage/',
    '<rootDir>/frontend/', // Stale pre-V8 snapshot (has own package.json, no independent jest config); excluded from tsconfig.json for the same reason
    '<rootDir>/railway-gateway/', // Separate NestJS project (has own tsconfig.json + package.json)
    '<rootDir>/frontend-and-backend-python-stack/', // Prototype sub-projects (davintrade-prototype has own tsconfig.json + package.json)
    '<rootDir>/seed-code/', // Seed/template code
    '<rootDir>/.claude/', // Claude worktrees
    '<rootDir>/davintrade-dot-com/', // davintrade.com marketing site (private repo, has own test setup)
  ],

  // ============================================================================
  // Module Path Ignore Patterns (Prevents Haste Map Collisions)
  // ============================================================================
  modulePathIgnorePatterns: [
    '<rootDir>/.claude/',
    '<rootDir>/Archive/',
    '<rootDir>/davintrade-dot-com/',
  ],

  // ============================================================================
  // Coverage Collection (What Files to Measure)
  // ============================================================================
  // Collects coverage from all production code (components, lib, app, pages)
  // Excludes: type definitions, dependencies, build outputs
  collectCoverageFrom: [
    'components/**/*.{js,jsx,ts,tsx}',
    'lib/**/*.{js,jsx,ts,tsx}',
    'app/**/*.{js,jsx,ts,tsx}',
    'pages/**/*.{js,jsx,ts,tsx}',
    '!**/*.d.ts',
    '!**/node_modules/**',
    '!**/.next/**',
    '!**/coverage/**',
  ],

  // ============================================================================
  // Coverage Thresholds (QUALITY GATE - Blocks CI/CD if not met)
  // ============================================================================
  // These thresholds are enforced by Jest and will fail the build if not met.
  // Thresholds updated after Phase 1 Testing Framework implementation.
  //
  // Current coverage (as of Phase 1 completion):
  //   - statements: 21.41%
  //   - branches: 13.75%
  //   - functions: 18.68%
  //   - lines: 21.72%
  //
  // Thresholds set with ~3-4% safety margin to allow for new code additions
  // while maintaining quality. If adding new features causes coverage to drop
  // below thresholds, add tests for the new code before merging.
  //
  // Long-term target: statements: 45%, branches: 50%, lines: 45%, functions: 60%
  // WHY THIS MATTERS: Low coverage = untested code = production bugs
  //
  // To check detailed coverage by path: npm run coverage:report
  coverageThreshold: {
    global: {
      statements: 18, // Current: 21.41%, Margin: +3.41%
      branches: 10, // Current: 13.75%, Margin: +3.75%
      functions: 15, // Current: 18.68%, Margin: +3.68%
      lines: 18, // Current: 21.72%, Margin: +3.72%
    },
  },

  // ============================================================================
  // Test File Patterns (Where Jest Looks for Tests)
  // ============================================================================
  // CRITICAL: Must follow pattern ComponentName.test.tsx in __tests__/ folder
  // Prevents Haste Map collisions by organizing tests properly
  testMatch: ['**/__tests__/**/*.test.ts', '**/__tests__/**/*.test.tsx'],

  // ============================================================================
  // Module File Extensions (Import Resolution Order)
  // ============================================================================
  // Jest tries these extensions in order when resolving imports
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json', 'node'],

  // ============================================================================
  // Transform Ignore Patterns
  // ============================================================================
  // By default Jest doesn't transform node_modules, but some packages like
  // next-auth use ESM syntax that needs to be transformed. Include all ESM
  // dependencies that next-auth relies on.
  transformIgnorePatterns: [
    'node_modules/(?!(next-auth|@auth|@panva|uuid|nanoid|jose|preact|preact-render-to-string)/)',
  ],

  // ============================================================================
  // Coverage Reporting
  // ============================================================================
  // Enable coverage collection and specify output format/directory
  collectCoverage: true,
  coverageReporters: ['lcov', 'text', 'text-summary'],
  coverageDirectory: 'coverage',
};

// Create Jest configuration with Next.js
module.exports = createJestConfig(config);
