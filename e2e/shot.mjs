// Screenshot helper for comparing screens with the reference video frames.
// Usage: node e2e/shot.mjs <baseUrl> <employeeId> <path> <outFile> [width] [height]
import { chromium } from "@playwright/test";

const [base, employeeId, path, out, width = "1920", height = "1080"] = process.argv.slice(2);
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: Number(width), height: Number(height) }, deviceScaleFactor: 1 });
const page = await context.newPage();
if (employeeId && employeeId !== "-") {
  const r = await page.request.post(`${base}/api/session`, { data: { employeeId } });
  if (!r.ok()) throw new Error("sign-in failed " + r.status());
}
await page.goto(base + path, { waitUntil: "networkidle" });
await page.waitForTimeout(1200);
await page.screenshot({ path: out });
await browser.close();
console.log("saved", out);
