import type { NextConfig } from "next";

// The interface is exported as static files and served by apps/server, so
// the phone runs one Node.js process, not two.
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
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
