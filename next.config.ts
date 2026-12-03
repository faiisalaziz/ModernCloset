import type { NextConfig } from 'next';
import { securityHeaders } from './src/lib/security-headers';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // argon2 is a native module: load it from node_modules at runtime instead of bundling it.
  serverExternalPackages: ['@node-rs/argon2'],
  // CSP, framing, HSTS and friends on every response (see src/lib/security-headers.ts).
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders({ production: process.env.NODE_ENV === 'production' }) }];
  },
};

export default nextConfig;
