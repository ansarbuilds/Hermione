import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@hermione/domain", "@hermione/db"],
};

export default nextConfig;
