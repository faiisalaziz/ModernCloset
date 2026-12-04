import type { NextConfig } from 'next';
import { indexingAllowed } from './src/lib/seo';
import { securityHeaders } from './src/lib/security-headers';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // End-to-end tests build into their own folder so they never replace your normal build.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  // argon2 is a native module: load it from node_modules at runtime instead of bundling it.
  serverExternalPackages: ['@node-rs/argon2'],
  images: {
    // Smallest files first (AVIF, then WebP); optimised copies are cached for 30 days (sources never
    // change under the same URL: uploads get new Cloudinary ids, bundled photos are content-hashed).
    formats: ['image/avif', 'image/webp'],
    minimumCacheTTL: 30 * 24 * 60 * 60,
  },
  // CSP, framing, HSTS and friends on every response (see src/lib/security-headers.ts).
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders({
          production: process.env.NODE_ENV === 'production',
          https: (process.env.APP_URL ?? '').startsWith('https://'),
          // End-to-end tests upload to a fake Cloudinary; never on deployed servers (APP_ENV set).
          testUploadOrigin: process.env.CLOUDINARY_API_URL && !process.env.APP_ENV ? new URL(process.env.CLOUDINARY_API_URL).origin : undefined,
        }),
      },
      // Staging, previews and local builds: tell search engines to stay away, on every response.
      ...(indexingAllowed() ? [] : [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }]),
      // Demo photos in /public: cache for a day, then revalidate in the background.
      { source: '/demo/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
    ];
  },
};

export default nextConfig;
