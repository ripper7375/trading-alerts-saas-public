// Conditionally load bundle analyzer only when ANALYZE=true
// This prevents errors when @next/bundle-analyzer is not installed
const withBundleAnalyzer =
  process.env.ANALYZE === 'true'
    ? require('@next/bundle-analyzer')({ enabled: true })
    : (config) => config;

// `next build` and `next start` run with NODE_ENV=production; `next dev` and
// Jest do not. Only what production does not need is gated on this below.
const isProduction = process.env.NODE_ENV === 'production';

// CODE-11 (WS-18): pages get their CSP, with a per-request nonce, from proxy.ts.
// This static one is for the responses proxy.ts gives none, and must never reach
// a page: on Vercel a CSP header set here also reaches the renderer and replaces
// the proxy's, so the framework scripts lose their nonce and are blocked.
// Keep its directives in step with lib/security/csp.ts (a test compares them).
//
// connect.facebook.net / www.facebook.com: the Meta Pixel, which loads only
// after the visitor accepts marketing cookies (order TA-T2, loader in TA-T3).
// 'unsafe-inline': nothing renders a nonce into these responses.
// 'unsafe-eval' (React's debugging in development) and the local development
// service on localhost:3001 are NOT part of the production policy.
// Direct uploads to R2 (reseller screen recordings, View Bonus v2 M2; payment proofs, Remittance
// Agent M4b): the exact bucket origin, never a wildcard, and only when the variables are a plain
// host. Same rule as r2EvidenceOrigin() / r2RemittanceOrigin() in lib/security/csp.ts. Read at
// build time: set the variables before building.
const r2Account = process.env.R2_ACCOUNT_ID || '';
const r2BucketOrigin = (bucket) =>
  /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) &&
  /^[a-z0-9]{1,64}$/i.test(r2Account)
    ? `https://${bucket}.${r2Account}.r2.cloudflarestorage.com`
    : null;
const R2_EVIDENCE_ORIGIN = r2BucketOrigin(process.env.R2_RESELLER_BUCKET || '');
// The payment proofs PUT from /pay/local (Remittance Agent M4b): connect-src only.
const R2_REMITTANCE_ORIGIN = r2BucketOrigin(
  process.env.R2_REMITTANCE_BUCKET || ''
);
const R2_UPLOAD_ORIGINS = [R2_EVIDENCE_ORIGIN, R2_REMITTANCE_ORIGIN]
  .filter(Boolean)
  .map((origin) => ` ${origin}`)
  .join('');

const STATIC_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? '' : " 'unsafe-eval'"} https://js.stripe.com https://checkout.stripe.com https://s3.tradingview.com https://challenges.cloudflare.com https://connect.facebook.net`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://*.githubusercontent.com https://*.stripe.com https://*.public.blob.vercel-storage.com https://i.ytimg.com https://*.tradingview.com https://www.facebook.com",
  "font-src 'self' data:",
  `connect-src 'self' https://api.stripe.com https://checkout.stripe.com https://operation-service-production.up.railway.app wss://operation-service-production.up.railway.app${isProduction ? '' : ' http://localhost:3001 ws://localhost:3001'} https://chat-api.davintrade.app wss://chat-api.davintrade.app https://*.vercel-analytics.com https://*.tradingview.com https://www.facebook.com${R2_UPLOAD_ORIGINS}`,
  "frame-src 'self' https://js.stripe.com https://checkout.stripe.com https://www.youtube-nocookie.com https://www.tradingview-widget.com https://*.tradingview.com https://challenges.cloudflare.com",
  "frame-ancestors 'self'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

// Exactly what proxy.ts leaves out: /api/** (bare and under a country prefix it
// strips) and the paths its matcher skips, written as the matcher writes them.
// __tests__/lib/next-config-headers.test.ts fails if the two drift apart.
const COUNTRY_PREFIXES =
  'gb|in|ng|pk|vn|id|th|za|tr|us|eu|jp|ae|fr|kr|br|my|ph|mx|cl';
const PATHS_WITHOUT_NONCE_POLICY = [
  '/api/:path*',
  `/:country(${COUNTRY_PREFIXES})/api/:path*`,
  '/:path((?:_next/static|_next/image|favicon.ico).*)',
  '/:path(.*\\.(?:svg|png|jpg|jpeg|gif|webp))',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable React strict mode for better development experience
  reactStrictMode: true,

  // Image optimization configuration
  images: {
    // Allow images from these domains
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com', // Google OAuth profile images
      },
      {
        protocol: 'https',
        hostname: 'avatars.githubusercontent.com', // GitHub OAuth profile images
      },
      {
        protocol: 'https',
        hostname: '*.vercel.app', // Vercel preview deployments
      },
      {
        protocol: 'https',
        hostname: '*.railway.app', // Railway deployments
      },
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com', // Marketing-resources media-kit uploads (Vercel Blob)
      },
    ],
    // Optimize images for faster loading
    formats: ['image/avif', 'image/webp'],
  },

  // Environment variables exposed to the browser (NEXT_PUBLIC_*)
  env: {
    // MT5 Service URL for client-side health checks (optional)
    // Actual API calls go through Next.js API routes
  },

  // Experimental & Optimization features for Next.js 16
  experimental: {
    // Reclaim unreachable Turbopack work from memory and the persistent cache
    turbopackGc: true,
    // Compile client dynamic imports when first requested during development
    turbopackLazyDynamicImports: true,
    // Run Node.js build tooling in worker threads
    turbopackPluginRuntimeStrategy: 'workerThreads',
    // Enable server actions (stable in Next.js 15/16)
    serverActions: {
      bodySizeLimit: '2mb',
    },
    // Tree-shake heavy UI and icon libraries
    optimizePackageImports: [
      'lucide-react',
      'recharts',
      '@radix-ui/react-icons',
      'date-fns',
    ],
  },

  // Transpile packages for Turbopack compatibility
  transpilePackages: ['ioredis'],

  // Turbopack configuration (Next.js bundler)
  turbopack: {},

  // Production optimizations
  ...(process.env.NODE_ENV === 'production' && {
    // Disable x-powered-by header for security
    poweredByHeader: false,

    // Enable compression
    compress: true,

    // Generate source maps for error tracking (optional)
    productionBrowserSourceMaps: false,
  }),

  // Headers for security and caching
  async headers() {
    return [
      {
        // Apply to all routes
        source: '/:path*',
        headers: [
          {
            key: 'X-DNS-Prefetch-Control',
            value: 'on',
          },
          {
            key: 'X-Frame-Options',
            value: 'SAMEORIGIN',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          // HSTS - Enforce HTTPS (2 years, include subdomains, preload)
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          // Permissions Policy - Restrict browser features
          {
            key: 'Permissions-Policy',
            value:
              'camera=(), microphone=(), geolocation=(), interest-cohort=()',
          },
          // No X-XSS-Protection header: the legacy XSS auditor it controlled is
          // gone from every current browser, and the filter it enabled was
          // itself an attack surface in the old ones. The CSP is the control:
          // proxy.ts for pages, STATIC_CONTENT_SECURITY_POLICY for the rest.
        ],
      },
      ...PATHS_WITHOUT_NONCE_POLICY.map((source) => ({
        source,
        headers: [
          {
            key: 'Content-Security-Policy',
            value: STATIC_CONTENT_SECURITY_POLICY,
          },
        ],
      })),
      {
        // Cache static assets
        source: '/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
    ];
  },

  // Rewrites for API proxying (optional - if needed)
  async rewrites() {
    return [
      // Proxy MT5 health check to Flask service (optional)
      // This allows client-side health monitoring without exposing Flask URL
      // {
      //   source: '/api/mt5/health',
      //   destination: `${process.env.MT5_SERVICE_URL}/api/health`,
      // },
    ];
  },

  // Redirects for old routes or marketing (optional)
  async redirects() {
    return [
      // Session 6-2 (DECISION-LOG.md F62): app/admin/* merged into
      // app/(dashboard)/admin/*, retiring the standalone admin login page.
      // Every admin signs in through the standard /login flow now; the
      // (dashboard)/admin/layout.tsx role check still gates the panel.
      {
        source: '/admin/login',
        destination: '/login',
        permanent: true,
      },
      // The Business Intelligence pages moved from /admin/dashboards/* to
      // /admin/business-intelligence (/admin/dashboards is now the admin home).
      // Bookmarks and the threshold-alert e-mails sent before the move still land.
      {
        source: '/admin/dashboards/executive',
        destination: '/admin/business-intelligence',
        permanent: true,
      },
      {
        source: '/admin/dashboards/:page(revenue|users|regional|affiliates)',
        destination: '/admin/business-intelligence/:page',
        permanent: true,
      },
    ];
  },

  // The Reseller Agreement .docx templates are read with fs at request time (lib/reseller/
  // agreement-docx.ts): ship them with the Draft download route's serverless function.
  outputFileTracingIncludes: {
    '/api/admin/resellers/[id]/contracts/[contractId]/draft-docx': [
      './lib/reseller/templates/*.docx',
    ],
  },

  // The /dev previews read the engine fixtures from disk and answer 404 in a production
  // build, so those fixtures (3.6 MB) do not go into the deployment.
  outputFileTracingExcludes: {
    '/dev/**': ['./davintrade-stack-d-and-e/**'],
  },

  // Exclude test and prisma packages from the bundle
  serverExternalPackages: [
    '@playwright/test',
    'playwright',
    'playwright-core',
    '@prisma/client',
    '@prisma/client-runtime-utils',
  ],

  // Webpack configuration (for advanced customization)
  webpack: (config, { isServer }) => {
    // Handle chart library (lightweight-charts) properly
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
      };
    }

    // Exclude test/E2E packages from bundle
    config.externals = config.externals || [];
    if (Array.isArray(config.externals)) {
      config.externals.push(
        '@playwright/test',
        'playwright',
        'playwright-core'
      );
    }

    return config;
  },
};

module.exports = withBundleAnalyzer(nextConfig);
