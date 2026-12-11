import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));
// The live model key and model refs; never printed.
if (existsSync(path.join(root, ".env.local"))) process.loadEnvFile(path.join(root, ".env.local"));
if (process.env.AI_PROVIDER === "fake") delete process.env.AI_PROVIDER;

/** Live golden conversations (manual, calls the real model): `pnpm --filter @sto/web agent:golden`. */
export default defineConfig({
  resolve: { alias: { "@": root, "server-only": path.join(root, "test/server-only-stub.ts") } },
  test: {
    environment: "node",
    include: ["test/golden.live.ts"],
    testTimeout: 360_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    env: { AUTH_SECRET: process.env.AUTH_SECRET ?? "golden-secret-golden-secret-golden-secret-00" },
  },
});
