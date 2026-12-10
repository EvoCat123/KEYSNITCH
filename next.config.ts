import type { NextConfig } from "next";

const isGitHubPages = process.env.GITHUB_PAGES === "true";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "export",
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  basePath: isGitHubPages ? "/KEYSNITCH" : "",
  assetPrefix: isGitHubPages ? "/KEYSNITCH/" : undefined,
};

export default nextConfig;
