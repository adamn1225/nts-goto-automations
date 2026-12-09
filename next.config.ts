import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    const origin = new URL(process.env.APP_URL || "http://localhost:3000");
    return origin.hostname === "localhost" ? [{
      source: "/:path*",
      has: [{ type: "host" as const, value: "127\\.0\\.0\\.1" }],
      destination: `${origin.origin}/:path*`,
      permanent: false,
    }] : [];
  },
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
