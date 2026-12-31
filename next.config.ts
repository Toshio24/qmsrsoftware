import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // The PDF fonts are read from disk, so they have to ship with the export routes.
  outputFileTracingIncludes: {
    "/api/exports/**": ["./src/lib/server/exports/fonts/*"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // No other site may frame the app and trick someone into clicking "Sign".
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
