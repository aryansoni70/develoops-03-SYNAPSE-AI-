// M5: the Stop button ends a live reply; the partial reply is saved as "stopped".
// Usage: node e2e/m5-stop.mjs <baseUrl>
import { chromium } from "@playwright/test";
const [base] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
await page.goto(`${base}/login`);
await page.getByRole("button", { name: /Aarav/ }).first().click();
await page.waitForURL(u => !u.pathname.startsWith("/login"));
await page.goto(`${base}/`);
const box = page.getByRole("textbox", { name: "Message" });
await box.fill("Compare every plan in detail and explain each trade-off at length.");
await box.press("Enter");
await page.waitForURL(/[?&]c=/);
const stop = page.getByRole("button", { name: "Stop the reply" });
await stop.waitFor({ timeout: 30000 });
await page.waitForTimeout(2500);
await stop.click();
const reply = page.locator('article[data-role="assistant"]').last();
for (let i = 0; i < 40; i++) { if ((await reply.getAttribute("data-status")) === "stopped") break; await page.waitForTimeout(500); }
console.log("status after stop:", await reply.getAttribute("data-status"));
console.log("send button back:", await page.getByRole("button", { name: "Send message" }).isVisible());
await browser.close();
