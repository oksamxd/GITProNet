import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname, '../../'),
  transpilePackages: ['@gitpronet/config', '@gitpronet/types', '@gitpronet/validation'],
};

export default nextConfig;
