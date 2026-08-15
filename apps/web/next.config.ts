import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@arvo/ui', '@arvo/core', '@arvo/db', '@arvo/config', '@arvo/providers'],
  typedRoutes: true,
  poweredByHeader: false,
};

export default config;
