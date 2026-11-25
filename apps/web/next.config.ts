import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@hermione/domain"],
  output: "standalone",
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
