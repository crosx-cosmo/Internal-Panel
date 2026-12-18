import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

export default function nextConfig(phase: string): NextConfig {
  const isDevServer = phase === PHASE_DEVELOPMENT_SERVER;
  const isVercel = Boolean(process.env.VERCEL);

  return {
    distDir: isDevServer ? '.next-dev' : '.next',
    poweredByHeader: false,
    reactStrictMode: true,
    eslint: {
      ignoreDuringBuilds: true,
    },
    typescript: {
      ignoreBuildErrors: false,
    },
    images: {
      remotePatterns: [
        {
          protocol: 'https',
          hostname: 'picsum.photos',
          port: '',
          pathname: '/**',
        },
      ],
    },
    output: isVercel ? undefined : 'standalone',
    productionBrowserSourceMaps: false,
    outputFileTracingIncludes: {
      '/api/backend/export': [
        './backend/**/*',
        './app/api/**/*.ts',
        './lib/*.ts',
        './crosx_supabase_setup.sql',
        './package.json',
      ],
    },
    outputFileTracingExcludes: {
      '*': [
        'node_modules/@img/**',
        'node_modules/sharp/**',
        'node_modules/caniuse-lite/**',
        'node_modules/postcss/**',
        'node_modules/autoprefixer/**',
        'node_modules/tailwindcss/**',
        'node_modules/@tailwindcss/**',
        'node_modules/eslint/**',
        'node_modules/eslint-config-next/**',
        'node_modules/typescript/**',
        'node_modules/@types/**',
        'node_modules/next/dist/compiled/amphtml-validator/**',
        'node_modules/next/dist/compiled/@vercel/nft/**',
        'node_modules/read-excel-file/**',
        'node_modules/write-excel-file/**',
        'node_modules/recharts/**',
        'node_modules/d3-*/**',
        'node_modules/victory-vendor/**',
        'node_modules/sonner/**',
      ],
    },
    experimental: {
      webpackBuildWorker: true,
      parallelServerCompiles: true,
      parallelServerBuildTraces: true,
      optimizePackageImports: [
        'lucide-react',
        'recharts',
        'motion',
        '@radix-ui/react-dialog',
        '@radix-ui/react-popover',
        '@radix-ui/react-dropdown-menu',
        '@radix-ui/react-tabs',
        '@radix-ui/react-tooltip',
      ],
    },
    transpilePackages: ['motion'],
    webpack: (config, { dev }) => {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      if (dev && process.env.DISABLE_HMR === 'true') {
        config.watchOptions = {
          ignored: /.*/,
        };
      }
      return config;
    },
    async headers() {
      const scriptSrc = isDevServer
        ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com"
        : "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com";
      const cspDirectives = [
        "default-src 'self'",
        scriptSrc,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com data:",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https://*.supabase.co https://challenges.cloudflare.com",
        "frame-src 'self' https://challenges.cloudflare.com",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');

      return [
        {
          source: '/:path*',
          headers: [
            {
              key: 'X-Robots-Tag',
              value: 'noindex, nofollow, noarchive, nosnippet, noimageindex',
            },
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'X-DNS-Prefetch-Control', value: 'off' },
            { key: 'Referrer-Policy', value: 'no-referrer' },
            { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
            { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
            {
              key: 'Permissions-Policy',
              value:
                'camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=(), interest-cohort=()',
            },
            {
              key: 'Strict-Transport-Security',
              value: 'max-age=63072000; includeSubDomains; preload',
            },
            {
              key: 'Content-Security-Policy',
              value: cspDirectives,
            },
          ],
        },
        {
          source: '/api/:path*',
          headers: [
            {
              key: 'Cache-Control',
              value: 'no-store, no-cache, must-revalidate, private',
            },
            {
              key: 'X-Robots-Tag',
              value: 'noindex, nofollow, noarchive, nosnippet, noimageindex',
            },
          ],
        },
        {
          source: '/_next/static/:path*',
          headers: [
            {
              key: 'Cache-Control',
              value: isDevServer
                ? 'no-store, no-cache, must-revalidate'
                : 'public, max-age=31536000, immutable',
            },
          ],
        },
        {
          source: '/assets/:path*',
          headers: [
            {
              key: 'Cache-Control',
              value: 'public, max-age=86400, stale-while-revalidate=604800',
            },
          ],
        },
      ];
    },
  };
}
