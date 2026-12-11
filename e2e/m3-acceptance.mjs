// M3 acceptance through the real UI: PS demo steps 1–3 (record pause → first breach; live edits; plans disagree at ₹500).
// Usage: node e2e/m3-acceptance.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";

const [base, out] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
const step = (name) => console.log("·", name);
const expectText = async (locator, re, what) => {
  await locator.waitFor({ timeout: 15000 });
  for (let i = 0; i < 30; i++) {
    const t = await locator.innerText();
    if (re.test(t)) return t;
    await page.waitForTimeout(300);
  }
  throw new Error(`${what}: expected ${re}, got: ${(await locator.innerText()).slice(0, 300)}`);
};

step("sign in as manager through /login");
await page.goto(`${base}/login`);
await page.getByRole("button", { name: /Aarav/ }).first().click();
await page.waitForURL(u => !u.pathname.startsWith("/login"));
const reset = await page.request.post(`${base}/api/reset`);
if (!reset.ok()) throw new Error("reset failed");
await page.goto(`${base}/`);

step("record the supplier pause from the sidebar card");
await page.getByRole("button", { name: /Record disruption/ }).first().click();
const dialog = page.getByRole("dialog");
await dialog.waitFor();
await dialog.getByRole("combobox", { name: "Affected" }).click();
await page.getByRole("option", { name: /S-CCS/ }).click();
await dialog.getByRole("button", { name: "Record" }).click();
await page.waitForURL(/brief=/);
const t0 = Date.now();
const breach = await expectText(page.getByTestId("first-breach"), /PU-216/, "first breach");
console.log("  first breach in", Date.now() - t0, "ms:", breach.replace(/\s+/g, " "));
await page.screenshot({ path: `${out}/m3-brief-overview.png` });

step("change a deadline in the Orders tab");
await page.getByRole("tab", { name: /Orders/ }).click();
await page.getByRole("button", { name: /Due time for PU-216/ }).click();
const due = page.getByRole("textbox", { name: /Due time for PU-216/ }).or(page.locator('input[aria-label="Due time for PU-216"]'));
await due.fill("2027-03-30T12:00");
await due.press("Enter");
const t1 = Date.now();
await expectText(page.locator('tr[data-order="PU-216"]'), /30 Mar/, "PU-216 due updated");
console.log("  deadline edit reflected in", Date.now() - t1, "ms");
await page.screenshot({ path: `${out}/m3-brief-orders.png` });
await page.getByRole("button", { name: /Due time for PU-216/ }).click();
await due.fill("2027-03-26T12:00");
await due.press("Enter");
await expectText(page.locator('tr[data-order="PU-216"]'), /26 Mar/, "PU-216 due restored");

step("change an arrival in the Options tab");
await page.getByRole("tab", { name: /Options/ }).click();
const etaBtn = page.getByRole("button", { name: /ETA for Q-31/ });
const etaBefore = await etaBtn.innerText();
await etaBtn.click();
const eta = page.locator('input[aria-label="ETA for Q-31"]');
await eta.fill("2027-03-27T15:00");
await eta.press("Enter");
await expectText(page.locator('tr[data-option="Q-31"]'), /27 Mar, 15:00/, "Q-31 ETA");
await etaBtn.click();
await eta.fill("2027-03-27T09:00");
await eta.press("Enter");
await expectText(page.locator('tr[data-option="Q-31"]'), /27 Mar, 09:00/, "Q-31 ETA restored");
console.log("  ETA", etaBefore, "→ 27 Mar, 15:00 → restored");

step("set the budget to ₹500 from the KPI tile; plans disagree");
await page.getByRole("tab", { name: /Overview/ }).click();
await page.getByRole("button", { name: /Disruption budget/ }).click();
const budget = page.locator('input[aria-label="Disruption budget"]');
await budget.fill("500");
await budget.press("Enter");
await expectText(page.getByTestId("kpi-tiles"), /₹500/, "budget tile");
await page.getByRole("tab", { name: /Plans/ }).click();
const mostOrders = await expectText(page.locator('[data-strategy="most-orders"]'), /₹300/, "most-orders cost");
const earliest = await expectText(page.locator('[data-strategy="earliest-deadline"]'), /₹360/, "earliest-deadline cost");
const tradeoff = await page.getByTestId("tradeoff").innerText();
console.log("  most orders:", mostOrders.replace(/\s+/g, " ").slice(0, 120));
console.log("  earliest:", earliest.replace(/\s+/g, " ").slice(0, 120));
console.log("  trade-off:", tradeoff.replace(/\s+/g, " "));
await page.screenshot({ path: `${out}/m3-brief-plans.png` });

step("activity lists the edits");
await page.getByRole("tab", { name: /Activity/ }).click();
await expectText(page.getByTestId("activity-list"), /budget|disruptionBudget/i, "activity");

step("resolve restores the projection");
await page.getByRole("button", { name: "More brief actions" }).click();
await page.getByRole("menuitem", { name: "Resolve disruption" }).click();
await page.getByRole("tab", { name: /Overview/ }).click();
await expectText(page.getByTestId("kpi-tiles"), /Orders at risk\s*0/, "after resolve");

await page.request.post(`${base}/api/reset`);
if (errors.length) throw new Error("page errors: " + errors.join("\n"));
console.log("M3 acceptance passed");
await browser.close();
