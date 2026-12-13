/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [{ source: "/slot", destination: "/slots", permanent: false }];
  },
};

export default nextConfig;
