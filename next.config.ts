import { removeUrlProtocol } from '@/utility/url';
import type { NextConfig } from 'next';
import { RemotePattern } from 'next/dist/shared/lib/image-config';
import path from 'path';
import { bootstrap, writeBuildSnapshot } from './configuration/bootstrap.cjs';

module.exports = async (phase: string) => {
  if (phase === 'phase-production-build') process.env.NILEFRAME_IS_BUILD = '1';
  const snapshot = await bootstrap(phase);

  const HOSTNAME_CLOUDFLARE_R2 =
    process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN;
  const DRIVE_STORAGE_URL = process.env.DRIVE_STORAGE_BASE_URL;

  const generateRemotePattern = (
    value: string,
  ): RemotePattern => {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${removeUrlProtocol(value)}`);
    return {
      protocol: url.protocol === 'http:' ? 'http' : 'https',
      hostname: url.hostname,
      port: url.port,
      pathname: '/**',
    };
  };

  const remotePatterns: RemotePattern[] = [];

  if (HOSTNAME_CLOUDFLARE_R2) {
    remotePatterns.push(generateRemotePattern(HOSTNAME_CLOUDFLARE_R2));
  }
  if (DRIVE_STORAGE_URL) {
    remotePatterns.push(generateRemotePattern(DRIVE_STORAGE_URL));
  }
  const LOCALE = process.env.NEXT_PUBLIC_LOCALE || 'en-us';
  const LOCALE_ALIAS = './date-fns-locale-alias';
  const LOCALE_DYNAMIC = `i18n/locales/${LOCALE}`;

  const IMAGE_QUALITY =
    process.env.NEXT_PUBLIC_IMAGE_QUALITY
      ? parseInt(process.env.NEXT_PUBLIC_IMAGE_QUALITY)
      : 75;

  const buildWorkers = Number(process.env.MEDIA_PANEL_BUILD_WORKERS);

  const nextConfig: NextConfig = {
    poweredByHeader: false,
    compiler: {
      runAfterProductionCompile: async ({ distDir }) => writeBuildSnapshot(distDir, snapshot),
    },
    // Auth.js must use the same origin for authorization and token exchange.
    skipProxyUrlNormalize: true,
    // Jest runs CommonJS tests, while sanitize-html loads these ESM modules.
    transpilePackages: process.env.NODE_ENV === 'test'
      ? ['htmlparser2', 'domelementtype', 'domhandler', 'dom-serializer', 'domutils', 'entities']
      : undefined,
    experimental: {
      ...(Number.isSafeInteger(buildWorkers) && buildWorkers > 0 && {
        cpus: buildWorkers,
        staticGenerationMaxConcurrency: buildWorkers,
      }),
    },
    async redirects() {
      return [{
        source: '/admin/configuration/:path*',
        destination: '/admin/settings/:path*',
        permanent: true,
      }, ...['grid', 'full'].map(view => ({
        source: `/${view}/shuffle/:order(ascending|descending)`,
        destination: `/${view}/shuffle`,
        permanent: true,
      }))];
    },
    async rewrites() {
      // Reuse the existing sorted-feed handlers for the single Shuffle mode.
      return ['grid', 'full'].map(view => ({
        source: `/${view}/shuffle`,
        destination: `/${view}/shuffle/descending`,
      }));
    },
    async headers() {
      return [{
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
        ],
      }];
    },
    env: {
      DRIVE_STORAGE_BASE_URL: process.env.DRIVE_STORAGE_BASE_URL,
      NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID: process.env.NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID,
      NEXT_PUBLIC_DRIVE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_DRIVE_STORAGE_BUCKET,
    },
    serverExternalPackages: [
      'fluent-ffmpeg',
      'ffmpeg-static',
      'ffprobe-static',
    ],
    outputFileTracingIncludes: {
      '/**/convertUploadToMedia': [
        './node_modules/ffmpeg-static/ffmpeg',
        './node_modules/ffprobe-static/bin/ffprobe',
      ],
    },
    images: {
      imageSizes: [200, 320, 480],
      qualities: [75, IMAGE_QUALITY],
      remotePatterns,
      minimumCacheTTL: 31536000,
    },
    turbopack: {
      root: __dirname,
      resolveAlias: {
        [LOCALE_ALIAS]: `@/${LOCALE_DYNAMIC}`,
      },
    },
    webpack: (config) => {
      config.resolve.alias = {
        ...config.resolve.alias,
        [LOCALE_ALIAS]: path.resolve(__dirname, `src/${LOCALE_DYNAMIC}`),
      };
      return config;
    },
  };

  return process.env.ANALYZE === 'true'
    ? require('@next/bundle-analyzer')()(nextConfig)
    : nextConfig;
};
