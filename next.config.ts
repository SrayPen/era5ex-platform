import type { NextConfig } from "next";

const isStaticExport =
  process.env.GITHUB_PAGES === "1" ||
  process.env.NEXT_PUBLIC_STATIC_EXPORT === "1";

const rawBasePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");

const nextConfig: NextConfig = isStaticExport
  ? {
      output: "export",
      trailingSlash: true,
      images: { unoptimized: true },
      ...(rawBasePath ? { basePath: rawBasePath, assetPrefix: rawBasePath } : {}),
    }
  : {};

export default nextConfig;
