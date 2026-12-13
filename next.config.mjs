/** @type {import("next").NextConfig} */
const nextConfig = {
  experimental: { serverActions: { bodySizeLimit: '4mb' } },
  allowedDevOrigins: ['10.45.154.254'],
};
export default nextConfig;
