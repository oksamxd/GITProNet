import path from 'path';
import type { NextConfig } from 'next';

function resolveApiOrigin(): string | null {
  const explicitUrl = process.env.API_INTERNAL_URL?.trim();
  if (explicitUrl) {
    return explicitUrl.replace(/\/$/, '');
  }
  const host = process.env.API_INTERNAL_HOST?.trim();
  if (host) {
    const normalized = /^https?:\/\//i.test(host) ? host : `https://${host}`;
    return normalized.replace(/\/$/, '');
  }
  return null;
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname, '../../'),
  transpilePackages: ['@gitpronet/config', '@gitpronet/types', '@gitpronet/validation'],
  async rewrites() {
    const apiOrigin = resolveApiOrigin();
    if (!apiOrigin) {
      return [];
    }
    return [
      {
        source: '/api/:path*',
        destination: `${apiOrigin}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
