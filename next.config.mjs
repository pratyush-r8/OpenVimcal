/** @type {import('next').NextConfig} */
const nextConfig = {
  // a self-contained server in .next/standalone, used by the Dockerfile (Vercel ignores it)
  output: "standalone",
  async redirects() {
    return [{ source: "/slot", destination: "/slots", permanent: false }];
  },
};

export default nextConfig;
