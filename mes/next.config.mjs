/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "qrcode"],
  allowedDevOrigins: ["127.0.0.1", "localhost"],
};

export default nextConfig;
