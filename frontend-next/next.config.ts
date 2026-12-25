import type { NextConfig } from 'next';

const api = process.env.NEXT_PUBLIC_API_BASE || '/api/v1';
const backend = new URL(api, 'https://localhost');
if (process.env.NODE_ENV === 'production' && backend.protocol !== 'https:') {
  throw new Error('Use an HTTPS API base URL or a same-origin path.');
}
const connect = api.startsWith('/') ? "'self'" : "'self' " + backend.origin;

const nextConfig: NextConfig = {
  // Static export keeps the single-server deployment: FastAPI serves the built UI.
  output: 'export',
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
  // Amplify reads these rules at the edge. Static hosts also need HTTP headers.
  // The post-build script adds an independent per-page script hash policy.
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        { key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src " + connect },
      ],
    }];
  },
};

export default nextConfig;
