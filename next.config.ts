import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

export default function nextConfig(phase: string): NextConfig {
  const isDevServer = phase === PHASE_DEVELOPMENT_SERVER;
  const isVercel = Boolean(process.env.VERCEL);

  return {
    distDir: isDevServer ? '.next-dev' : '.next',
    deploymentId: isDevServer ? `dev-${Date.now()}` : undefined,
    reactStrictMode: true,
    eslint: {
      ignoreDuringBuilds: false,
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
      ],
    },
    experimental: {
      webpackBuildWorker: true,
      parallelServerCompiles: true,
      parallelServerBuildTraces: true,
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
      return [
        {
          source: '/:path*',
          headers: [
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'X-DNS-Prefetch-Control', value: 'on' },
            {
              key: 'Referrer-Policy',
              value: 'strict-origin-when-cross-origin',
            },
            {
              key: 'Permissions-Policy',
              value: 'camera=(), microphone=(), geolocation=(), payment=()',
            },
            {
              key: 'Strict-Transport-Security',
              value: 'max-age=63072000; includeSubDomains; preload',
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
