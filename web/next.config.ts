import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    // Railway sets the commit at build time.
    BUILD_ID: process.env.RAILWAY_GIT_COMMIT_SHA ?? "",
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
