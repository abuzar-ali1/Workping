import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // "npm run try-online" builds into its own folder so it never mixes with the local dev server.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
