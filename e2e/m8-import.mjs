// M8 acceptance through the real UI with the live model (docs/11 M8 "Done when"):
// a 10-row customers CSV with odd headers (Account, Segment, Since) and two bad rows is imported
//  A. from Data → Import (columns guessed, bad rows reported, commit), and
//  B. from a chat attachment (the agent proposes the mapping card, the person confirms it, then
//     "Which of the new customers have orders at risk?" is answered from the imported rows).
// Usage: node e2e/m8-import.mjs <baseUrl> <outDir>
import { chromium } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [base, out] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const errors = [];
page.on("pageerror", e => errors.push(String(e)));
const step = name => console.log("·", name);
const LONG = 300000;

const dir = mkdtempSync(path.join(tmpdir(), "m8-"));
const csvFor = prefix => [
  "Account,Segment,Since,Mobile",
  `${prefix} Alpha Retail,Gold,2019-04-01,98260 10001`,
  `${prefix} Bravo Mobiles,standard,12/05/2021,98260 10002`,
  `${prefix} Charlie Traders,VIP,2018,98260 10003`,
  `${prefix} Delta Gadgets,silver,2022-01-15,98260 10004`,
  `${prefix} Echo Electronics,key,not a date,98260 10005`,
  `${prefix} Foxtrot Stores,nonsense,2020,98260 10006`,
  `${prefix} Gamma Wireless,key,2017,98260 10007`,
  `${prefix} Helix Cables,standard,2023,98260 10008`,
  `${prefix} India Imports,key,2016-08-30,98260 10009`,
  `${prefix} Juliet Stores,standard,2015,98260 10010`,
].join("\n");
const fileA = path.join(dir, "crm-data-tab.csv");
const fileB = path.join(dir, "crm-chat.csv");
writeFileSync(fileA, csvFor("Dtab"));
writeFileSync(fileB, csvFor("Chat"));

step("sign in as the manager and reset to the seed");
await page.goto(`${base}/login`);
await page.getByRole("button", { name: /Aarav/ }).first().click();
await page.waitForURL(u => !u.pathname.startsWith("/login"));
if (!(await page.request.post(`${base}/api/reset`)).ok()) throw new Error("reset failed");
const customerNames = async () => (await (await page.request.get(`${base}/api/customers`)).json()).rows?.map?.(r => r.name) ?? (await (await page.request.get(`${base}/api/customers`)).json()).map?.(r => r.name) ?? [];
const before = (await customerNames()).length;
console.log("  customers before:", before);

step("A. Data → Import: upload, review, import");
await page.goto(`${base}/data?tab=import`);
await page.getByTestId("import-file").setInputFiles(fileA);
const review = page.getByTestId("import-review");
await review.waitFor({ timeout: 30000 });
await page.getByTestId("import-preview-table").waitFor();
console.log("  target:", await review.getAttribute("data-import-target"));
if ((await review.getAttribute("data-import-target")) !== "customers") throw new Error("the file was not recognised as customers");
const mapping = await page.getByTestId("import-mapping").innerText();
console.log("  mapping:", mapping.replace(/\s+/g, " ").slice(0, 200));
const errs = await page.getByTestId("import-errors").innerText();
console.log("  errors:", errs.replace(/\s+/g, " ").slice(0, 260));
if (!/2 rows will be skipped/.test(errs)) throw new Error("expected 2 skipped rows");
await page.screenshot({ path: `${out}/m8-a-review.png` });
const commit = page.getByTestId("import-commit");
console.log("  button:", await commit.innerText());
if (!/Import 8 rows/.test(await commit.innerText())) throw new Error("expected 'Import 8 rows'");
await commit.click();
await page.getByTestId("import-done").waitFor({ timeout: 30000 });
await page.screenshot({ path: `${out}/m8-a-done.png` });
const afterA = await customerNames();
console.log("  customers after:", afterA.length);
if (afterA.length !== before + 8) throw new Error(`expected ${before + 8} customers, got ${afterA.length}`);
if (afterA.includes("Dtab Echo Electronics")) throw new Error("a bad row was imported");
await page.getByTestId("import-history").waitFor();
console.log("  history:", (await page.getByTestId("import-history").innerText()).replace(/\s+/g, " ").slice(0, 120));

step("B. chat attachment: the agent proposes the mapping, the person confirms");
await page.goto(`${base}/`);
await page.getByRole("button", { name: "Attach" }).click();
const chooser = page.waitForEvent("filechooser");
await page.getByRole("menuitem", { name: /Attach CSV/ }).click();
await (await chooser).setFiles(fileB);
const box = page.getByRole("textbox", { name: "Message" });
await box.fill("Import these new customers from our CRM export.");
const t0 = Date.now();
await box.press("Enter");
await page.waitForURL(/[?&]c=/);
const card = page.getByTestId("import-card");
await card.waitFor({ timeout: LONG });
console.log("  mapping card after", Date.now() - t0, "ms");
await page.getByTestId("import-preview-table").waitFor({ timeout: 30000 });
const chip = await page.getByTestId("user-attachment").first().innerText();
console.log("  user bubble shows the file:", chip.trim());
await page.locator('article[data-role="assistant"]').last().locator('[data-testid="message-actions"]').waitFor({ timeout: LONG });
console.log("  reply:", (await page.locator('article[data-role="assistant"]').last().innerText()).replace(/\s+/g, " ").slice(0, 260));
await page.screenshot({ path: `${out}/m8-b-card.png` });
const cardCommit = card.getByTestId("import-commit");
if (!/Import 8 rows/.test(await cardCommit.innerText())) throw new Error("card should offer 8 rows: " + (await cardCommit.innerText()));
if ((await customerNames()).length !== before + 8) throw new Error("the agent must not import by itself");
await cardCommit.click();
await card.getByTestId("import-done").waitFor({ timeout: 30000 });
if ((await customerNames()).length !== before + 16) throw new Error("expected 16 new customers after the chat import");
await page.screenshot({ path: `${out}/m8-b-done.png` });

step("B2. ask about the new customers (answer must come from the imported rows)");
await box.fill("Which of the new customers have orders at risk?");
const replies = page.locator('article[data-role="assistant"]');
const n = await replies.count();
await box.press("Enter");
await page.waitForFunction(k => document.querySelectorAll('article[data-role="assistant"]').length > k, n, { timeout: LONG });
await replies.last().locator('[data-testid="message-actions"]').waitFor({ timeout: LONG });
const answer = (await replies.last().innerText()).replace(/\s+/g, " ");
console.log("  answer:", answer.slice(0, 420));
await page.screenshot({ path: `${out}/m8-b-answer.png` });
if (!/Chat |new customers|none|no orders|not placed/i.test(answer)) throw new Error("the answer does not talk about the imported customers");

if (errors.length) throw new Error("page errors: " + errors.join(" | "));
console.log("PASS m8 import");
await browser.close();
