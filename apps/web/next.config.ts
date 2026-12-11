import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const workspaceRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

const nextConfig: NextConfig = {
  transpilePackages: ["@sto/shared", "@sto/db", "@sto/agent"],
  // PGlite ships WASM and is only used for local dev; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: { root: workspaceRoot },
  devIndicators: false,
  outputFileTracingRoot: workspaceRoot,
};

export default nextConfig;
