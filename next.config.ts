import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingExcludes: {
    "/*": ["./scripts/tanuki-word-gen/venv/**/*"],
    "/api/admin/content-workflow": [
      "./*.md",
      "./*.mjs",
      "./*.ts",
      "./*.json",
      "./apps/**/*",
      "./docs/**/*",
      "./public/**/*",
      "./scripts/**/*",
      "./supabase/**/*",
      "./templates/**/*",
      "./vercel.json",
      "./仕様書.md",
    ],
  },
};

export default nextConfig;
