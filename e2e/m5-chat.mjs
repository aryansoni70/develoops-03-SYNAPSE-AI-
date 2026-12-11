// M5 acceptance through the real UI with the live model: "What breaks first?" streams steps and a
// correct answer (checked against /api/board), and a display_chart stock timeline renders.
// Usage: node e2e/m5-chat.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";

const [base, out] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
const step = name => console.log("·", name);

step("sign in as manager and start from the seed");
await page.goto(`${base}/login`);
await page.getByRole("button", { name: /Aarav/ }).first().click();
await page.waitForURL(u => !u.pathname.startsWith("/login"));
if (!(await page.request.post(`${base}/api/reset`)).ok()) throw new Error("reset failed");

step("record the supplier pause from the sidebar card");
await page.goto(`${base}/`);
await page.getByRole("button", { name: /Record disruption/ }).first().click();
const dialog = page.getByRole("dialog");
await dialog.waitFor();
await dialog.getByRole("combobox", { name: "Affected" }).click();
await page.getByRole("option").first().click();
await dialog.getByRole("button", { name: "Record" }).click();
await page.waitForURL(/brief=/);
const board = await (await page.request.get(`${base}/api/board`)).json();
const fb = board.kpis.firstBreach;
if (!fb) throw new Error("no first breach after recording the pause");
console.log("  board says first breach:", fb.orderId, "short", fb.short);

step("ask 'What breaks first?' from the home composer");
await page.goto(`${base}/`);
const box = page.getByRole("textbox", { name: "Message" });
await box.fill("What breaks first?");
const t0 = Date.now();
await box.press("Enter");
await page.waitForURL(/[?&]c=/);
await page.getByTestId("steps").first().waitFor({ timeout: 60000 });
console.log("  first step row after", Date.now() - t0, "ms");
await page.screenshot({ path: `${out}/m5-streaming.png` });
const reply = page.locator('article[data-role="assistant"]').last();
await reply.locator('[data-testid="message-actions"]').waitFor({ timeout: 240000 });
const status = await reply.getAttribute("data-status");
const text = await reply.innerText();
console.log("  reply status", status, "after", Date.now() - t0, "ms");
console.log("  reply:", text.replace(/\s+/g, " ").slice(0, 400));
if (status !== "complete") throw new Error(`reply status ${status}`);
if (!text.includes(fb.orderId)) throw new Error(`answer does not name the first breach ${fb.orderId}`);
await page.screenshot({ path: `${out}/m5-answer.png` });

step("ask for the stock timeline chart");
await page.getByRole("textbox", { name: "Message" }).fill(`Show me the stock timeline chart for ${fb.orderId}.`);
await page.getByRole("textbox", { name: "Message" }).press("Enter");
const chart = page.getByTestId("chat-chart").last();
await chart.waitFor({ timeout: 240000 });
await page.locator('article[data-role="assistant"]').last().locator('[data-testid="message-actions"]').waitFor({ timeout: 240000 });
await page.locator(".recharts-surface").first().waitFor({ timeout: 20000 });
console.log("  chart kind:", await chart.getAttribute("data-chart-kind"));
await page.screenshot({ path: `${out}/m5-chart.png` });

step("open the chart in the brief");
await chart.getByRole("button", { name: /Open in the brief/ }).click();
await page.waitForURL(/brief=/);
await page.getByTestId("first-breach").waitFor({ timeout: 20000 });
await page.screenshot({ path: `${out}/m5-chart-brief.png` });

if (errors.length) throw new Error("page errors: " + errors.join(" | "));
console.log("PASS m5 chat");
await browser.close();
