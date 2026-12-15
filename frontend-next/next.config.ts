import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Static export keeps the single-server deployment: FastAPI serves the built UI.
  output: 'export',
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
};

export default nextConfig;
