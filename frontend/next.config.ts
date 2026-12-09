import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image (docker/frontend.Dockerfile) sets NEXT_OUTPUT=standalone: `next build` then emits
  // a self-contained server (.next/standalone) so the runtime image needs no node_modules.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // `next dev` (start-local.bat): hide the route-indicator bubble.
  // Compile and runtime errors are still shown.
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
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
