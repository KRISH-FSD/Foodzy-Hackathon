import path from 'node:path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

const nextConfig = (phase: string): NextConfig => ({
  // A production build cleans its output directory, including any live dev chunks.
  distDir: process.env.NEXT_DIST_DIR || (phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next'),
  devIndicators: false,
  transpilePackages: ['@twiggy/shared'],
  async headers() {
    return [
      { source: '/speech/assets/:path*', headers: [
        { key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' },
      ] },
    ];
  },
  async rewrites() {
    const backend = process.env.BACKEND_URL || 'http://127.0.0.1:4000';
    return [
      {
        source: '/api/eval/:path*',
        destination: `${backend}/api/eval/:path*`,
      },
      {
        source: '/api/auth/:path*',
        destination: `${backend}/api/auth/:path*`,
      },
      {
        source: '/api/profile',
        destination: `${backend}/api/profile`,
      },
      {
        source: '/api/restaurants/:path*',
        destination: `${backend}/api/restaurants/:path*`,
      },
      {
        source: '/api/restaurants',
        destination: `${backend}/api/restaurants`,
      },
      {
        source: '/api/cart/:path*',
        destination: `${backend}/api/cart/:path*`,
      },
      {
        source: '/api/cart',
        destination: `${backend}/api/cart`,
      },
      {
        source: '/api/orders/:path*',
        destination: `${backend}/api/orders/:path*`,
      },
      {
        source: '/api/orders',
        destination: `${backend}/api/orders`,
      },
      {
        source: '/api/preferences/:path*',
        destination: `${backend}/api/preferences/:path*`,
      },
      {
        source: '/api/group-orders/:path*',
        destination: `${backend}/api/group-orders/:path*`,
      },
      {
        source: '/api/group-orders',
        destination: `${backend}/api/group-orders`,
      },
      {
        source: '/api/health',
        destination: `${backend}/api/health`,
      },
      {
        source: '/mcp',
        destination: `${backend}/mcp`,
      },
    ];
  },
});

export default nextConfig;
