import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@hermione/core", "@hermione/domain"],
  output: "standalone",
  allowedDevOrigins: ["127.0.0.1"],
  // No resized images are served, so the image optimiser (and sharp) isn't needed.
  images: { unoptimized: true },
  // Keep the corner badge out of the way (and out of README screenshots).
  devIndicators: false,
};

export default nextConfig;
