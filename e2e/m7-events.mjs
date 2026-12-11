// M7 acceptance through the real UI with the live model (docs/11 M7 "Done when"):
//  A. recording the supplier pause opens its chat and produces an analysis with plan cards, no typing;
//  B. editing the budget marks the open cards stale (Approve disabled) and the agent re-proposes on its own;
//  C. the brief's Replay button starts another analysis run in the same chat.
// Usage: node e2e/m7-events.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";

const [base, out] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
const step = name => console.log("·", name);
const LONG = 300000;

step("sign in as the manager, reset to the seed");
await page.goto(`${base}/login`);
await page.getByRole("button", { name: /Aarav/ }).first().click();
await page.waitForURL(u => !u.pathname.startsWith("/login"));
if (!(await page.request.post(`${base}/api/reset`)).ok()) throw new Error("reset failed");

step("A. record the supplier pause; do not type anything");
await page.goto(`${base}/`);
await page.getByRole("button", { name: /Record disruption/ }).first().click();
const dialog = page.getByRole("dialog");
await dialog.waitFor();
await dialog.getByRole("combobox", { name: "Affected" }).click();
await page.getByRole("option").first().click();
await dialog.getByRole("button", { name: "Record" }).click();
await page.waitForURL(/[?&]c=/);
const conversationId = new URL(page.url()).searchParams.get("c");
const t0 = Date.now();
const cards = page.locator('article[data-role="assistant"] [data-testid="recommendation-card"]');
await cards.first().waitFor({ timeout: LONG });
console.log("  first plan card after", Date.now() - t0, "ms:", (await cards.first().innerText()).replace(/\s+/g, " ").slice(0, 160));
await page.locator('article[data-role="assistant"]').last().locator('[data-testid="message-actions"]').waitFor({ timeout: LONG });
const events = await page.locator('[data-role="event"]').allInnerTexts();
console.log("  event rows:", events.map(e => e.replace(/\s+/g, " ").slice(0, 90)).join(" | "));
if (!events.length) throw new Error("no [event] row in the chat");
await page.screenshot({ path: `${out}/m7-a-recorded.png` });
const typed = await page.locator('article[data-role="user"]').count();
if (typed) throw new Error(`a user message exists (${typed}) but nothing was typed`);
const draftsBefore = await (await page.request.get(`${base}/api/recommendations?conversation=${conversationId}`)).json();
const rows = Array.isArray(draftsBefore) ? draftsBefore : draftsBefore.items ?? draftsBefore.recommendations ?? [];
console.log("  cards in this chat:", rows.map(r => `${r.title} [${r.status}]`).join("; "));

step("B. change the budget: cards go stale at once, then the agent re-proposes");
const assistantBefore = await page.locator('article[data-role="assistant"]').count();
const r = await page.request.patch(`${base}/api/settings`, { data: { disruptionBudget: 500 } });
if (!r.ok()) throw new Error("budget change failed: " + (await r.text()));
await page.getByTestId("stale-bar").first().waitFor({ timeout: 20000 });
const approve = page.getByTestId("approve-card").first();
if (await approve.count() && !(await approve.isDisabled())) throw new Error("Approve is enabled on a stale card");
console.log("  stale bar shown, Approve disabled");
await page.screenshot({ path: `${out}/m7-b-stale.png` });
const t1 = Date.now();
await page.waitForFunction(n => document.querySelectorAll('article[data-role="assistant"]').length > n, assistantBefore, { timeout: LONG });
await page.locator('article[data-role="assistant"]').last().locator('[data-testid="message-actions"]').waitFor({ timeout: LONG });
console.log("  agent replied on its own after", Date.now() - t1, "ms:", (await page.locator('article[data-role="assistant"]').last().innerText()).replace(/\s+/g, " ").slice(0, 220));
await page.screenshot({ path: `${out}/m7-b-reproposed.png` });
const after = await (await page.request.get(`${base}/api/recommendations?conversation=${conversationId}`)).json();
const rows2 = Array.isArray(after) ? after : after.items ?? after.recommendations ?? [];
console.log("  cards now:", rows2.map(x => `${x.title} [${x.status}]`).join("; "));
if (!rows2.some(x => x.status === "draft")) throw new Error("no fresh draft card after the data change");

step("C. Replay in the brief starts another run");
const assistantC = await page.locator('article[data-role="assistant"]').count();
await page.getByRole("button", { name: "Replay analysis" }).click();
await page.waitForFunction(n => document.querySelectorAll('article[data-role="assistant"]').length > n, assistantC, { timeout: LONG });
await page.locator('article[data-role="assistant"]').last().locator('[data-testid="message-actions"]').waitFor({ timeout: LONG });
const evs = await page.locator('[data-role="event"]').allInnerTexts();
console.log("  event rows now:", evs.length, "· last:", evs.at(-1)?.replace(/\s+/g, " ").slice(0, 80));
await page.screenshot({ path: `${out}/m7-c-replay.png` });

if (errors.length) throw new Error("page errors: " + errors.join(" | "));
console.log("PASS m7 events");
await browser.close();
