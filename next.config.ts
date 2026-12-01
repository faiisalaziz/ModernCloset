import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // argon2 is a native module: load it from node_modules at runtime instead of bundling it.
  serverExternalPackages: ['@node-rs/argon2'],
};

export default nextConfig;
