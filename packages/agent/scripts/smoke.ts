/**
 * pnpm --filter @sto/agent smoke — one live planner round trip with the configured model.
 * Reads apps/web/.env.local (key and AI_MODEL_* refs) without printing it. Manual only.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSmoke } from '../src/smoke';

async function main(): Promise<void> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const envFile = path.resolve(here, '../../../apps/web/.env.local');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  // This script exists to test the real gateway, whatever AI_PROVIDER the app uses.
  process.env.AI_PROVIDER = 'live';
  const results = await runSmoke();
  for (const r of results) {
    const status = r.ok ? 'PASS' : 'FAIL';
    const tokens = r.ok ? `  ${r.tokensIn} in / ${r.tokensOut} out` : '';
    process.stdout.write(`${status}  ${r.role.padEnd(8)} ${r.check.padEnd(18)} ${String(r.ms).padStart(6)} ms${tokens}${r.error ? `  ${r.error}` : ''}\n`);
  }
  process.exitCode = results.every(r => r.ok) ? 0 : 1;
}

main().catch((err: unknown) => {
  process.stderr.write(`smoke failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
});
