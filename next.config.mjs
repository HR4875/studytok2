/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", destination: "/v2/index.html" },
        { source: "/v2", destination: "/v2/index.html" },
        { source: "/v2/", destination: "/v2/index.html" },
      ],
    };
  },
};
export default nextConfig;
