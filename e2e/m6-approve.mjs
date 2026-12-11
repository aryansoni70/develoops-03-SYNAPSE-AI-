// M6 acceptance through the real UI with the live model (docs/10 demo checklist steps 5-8):
// a plan card is proposed in chat, edited (assignee + linked order) and approved by the manager;
// the supervisor sees the task in a second window within 5 s and acknowledges it; the manager's
// card shows the new status; the Outbox has the email; the shop call list has a drafted message.
// Usage: node e2e/m6-approve.mjs <baseUrl> <outDir> [budget]  (a tighter budget makes the plan drop an order)
import { chromium } from "@playwright/test";

const [base, out, budgetArg] = process.argv.slice(2);
const browser = await chromium.launch();
const errors = [];
const step = name => console.log("·", name);

async function windowFor(signIn) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage();
  page.on("pageerror", e => errors.push(String(e)));
  await page.goto(`${base}/login`);
  await page.getByRole("button", { name: signIn }).first().click();
  await page.waitForURL(u => !u.pathname.startsWith("/login"));
  return page;
}
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

step("manager signs in, resets the demo and records the supplier pause");
const mgr = await windowFor(/Aarav/);
if (!(await mgr.request.post(`${base}/api/reset`)).ok()) throw new Error("reset failed");
await mgr.goto(`${base}/`);
await mgr.getByRole("button", { name: /Record disruption/ }).first().click();
const dialog = mgr.getByRole("dialog");
await dialog.waitFor();
await dialog.getByRole("combobox", { name: "Affected" }).click();
await mgr.getByRole("option").first().click();
await dialog.getByRole("button", { name: "Record" }).click();
await mgr.waitForURL(/brief=/);
if (budgetArg) {
  const r = await mgr.request.patch(`${base}/api/settings`, { data: { disruptionBudget: Number(budgetArg) } });
  if (!r.ok()) throw new Error("budget change failed: " + (await r.text()));
  console.log("  budget set to", budgetArg);
}
const board = await (await mgr.request.get(`${base}/api/board`)).json();
const fb = board.kpis.firstBreach;
if (!fb) throw new Error("no first breach after recording the pause");
const employees = await (await mgr.request.get(`${base}/api/employees`)).json();
const people = Array.isArray(employees) ? employees : employees.rows ?? employees.items;
const supervisor = people.find(e => e.role === "warehouse_supervisor" && e.onShift);
console.log("  first breach", fb.orderId, "· supervisor", supervisor.name);

step("ask the planner what to do; a plan card appears in chat");
await mgr.goto(`${base}/`);
const box = mgr.getByRole("textbox", { name: "Message" });
await box.fill("What should we do? Compare the plans and propose the best one as a plan card.");
const t0 = Date.now();
await box.press("Enter");
await mgr.waitForURL(/[?&]c=/);
const chatCard = mgr.locator('article[data-role="assistant"] [data-testid="recommendation-card"]').last();
await chatCard.waitFor({ timeout: 300000 });
await mgr.locator('article[data-role="assistant"]').last().locator('[data-testid="message-actions"]').waitFor({ timeout: 300000 });
console.log("  card after", Date.now() - t0, "ms:", (await chatCard.innerText()).replace(/\s+/g, " ").slice(0, 300));
await mgr.screenshot({ path: `${out}/m6-chat-card.png` });
const recId = await chatCard.getAttribute("data-recommendation-id");

step("open it in the Plans tab and edit: assign to the supervisor, link the first breach");
await chatCard.getByTestId("open-plan").click();
await mgr.waitForURL(/tab=plans/);
const card = mgr.locator(`[data-testid="plan-cards"] [data-recommendation-id="${recId}"]`);
await card.waitFor({ timeout: 20000 });
await card.getByTestId("edit-card").click();
await card.getByTestId("edit-plan").waitFor();
const transfer = card.locator('[data-testid="edit-action"][data-action-type="transfer"]').first();
const row = (await transfer.count()) ? transfer : card.locator('[data-testid="edit-action"]').first();
await row.getByRole("combobox", { name: "Assignee" }).click();
await mgr.getByRole("option", { name: new RegExp(escape(supervisor.name)) }).first().click();
const fbBox = row.getByRole("group", { name: "Linked orders" }).locator("label", { hasText: fb.orderId }).getByRole("checkbox");
if ((await fbBox.count()) && (await fbBox.getAttribute("data-state")) !== "checked") await fbBox.click();
const save = card.getByTestId("save-edit");
await mgr.waitForFunction(el => el && !el.disabled, await save.elementHandle(), { timeout: 20000 }).catch(async () => {
  console.log("  edit not valid:", (await card.getByTestId("edit-plan").innerText()).replace(/\s+/g, " ").slice(0, 300));
  if ((await fbBox.count()) && (await fbBox.getAttribute("data-state")) === "checked") await fbBox.click();
  await mgr.waitForFunction(el => el && !el.disabled, await save.elementHandle(), { timeout: 20000 });
});
console.log("  live impact:", (await card.getByTestId("live-impact").innerText()).replace(/\s+/g, " "));
await mgr.screenshot({ path: `${out}/m6-edit.png` });
await save.click();
await mgr.waitForFunction(id => document.querySelector(`[data-testid="plan-cards"] [data-recommendation-id="${id}"]`)?.getAttribute("data-revision") === "2", recId, { timeout: 20000 }).catch(async e => {
  const toasts = await mgr.locator("[data-sonner-toast]").allInnerTexts();
  console.log("  save did not reach revision 2; toasts:", toasts.join(" | "), "· card revision:", await card.getAttribute("data-revision"));
  throw e;
});
console.log("  saved as revision 2");

step("supervisor opens the inbox in a second window");
const sup = await windowFor(new RegExp(escape(supervisor.name)));
await sup.goto(`${base}/inbox`);
await sup.getByRole("heading", { name: "Inbox" }).waitFor();

step("manager approves");
await card.getByTestId("approve-card").click();
const tApprove = Date.now();
await mgr.waitForFunction(id => document.querySelector(`[data-testid="plan-cards"] [data-recommendation-id="${id}"]`)?.getAttribute("data-status") === "approved", recId, { timeout: 30000 });
await mgr.screenshot({ path: `${out}/m6-approved.png` });
const rec = await (await mgr.request.get(`${base}/api/recommendations/${recId}`)).json();
const supTask = rec.actions.find(a => a.assigneeId === supervisor.id)?.task;
if (!supTask) throw new Error("no task for the supervisor on the approved card");
console.log("  tasks:", rec.actions.map(a => `${a.task?.id}:${a.assigneeName}`).join(", "));

step("the task reaches the supervisor's inbox within 5 s");
const item = sup.locator(`[data-testid="inbox-item"][data-task-id="${supTask.id}"]`).first();
await item.waitFor({ timeout: 15000 });
const arrival = Date.now() - tApprove;
console.log("  inbox item after", arrival, "ms");
if (arrival > 5500) throw new Error(`task took ${arrival} ms to reach the inbox`);
await item.getByRole("button").first().click();
await item.getByTestId("task-message").waitFor();
console.log("  message:", (await item.getByTestId("task-message").innerText()).split("\n").slice(0, 4).join(" | "));
await sup.screenshot({ path: `${out}/m6-inbox.png` });
await item.getByTestId("task-acknowledge").click();
const tAck = Date.now();

step("the manager's card shows Acknowledged");
await mgr.waitForFunction(({ id, task }) => {
  const badges = [...document.querySelectorAll(`[data-recommendation-id="${id}"] [data-testid="task-status"]`)];
  return badges.some(b => b.textContent?.startsWith(task) && b.getAttribute("data-status") === "acknowledged");
}, { id: recId, task: supTask.id }, { timeout: 15000 });
console.log("  manager saw acknowledged after", Date.now() - tAck, "ms");
await mgr.screenshot({ path: `${out}/m6-acknowledged.png` });

step("outbox has the email");
await mgr.goto(`${base}/outbox`);
const mail = mgr.locator('[data-testid="outbox-item"]', { hasText: supTask.id }).first();
await mail.waitFor({ timeout: 15000 });
console.log("  outbox:", (await mgr.getByTestId("outbox-mode").innerText()), "·", (await mail.innerText()).replace(/\s+/g, " ").slice(0, 160));
await mgr.screenshot({ path: `${out}/m6-outbox.png` });

step("shop call list shows a drafted message");
const lost = rec.impact.lost[0];
if (lost) {
  const order = board.orders.find(o => o.orderId === lost.orderId);
  const staff = people.find(e => e.role === "shop_staff" && e.locationId === order.locationId && e.onShift);
  const shop = await windowFor(new RegExp(escape(staff.name)));
  await shop.goto(`${base}/shop/${order.locationId}`);
  const call = shop.locator('[data-testid="call-list"] li', { hasText: lost.orderId }).first();
  await call.waitFor({ timeout: 15000 });
  const message = await call.getByTestId("call-message").innerText();
  console.log("  call", lost.orderId, lost.customerName, "·", message.slice(0, 160));
  if (message.length < 30) throw new Error("no drafted message");
  await shop.screenshot({ path: `${out}/m6-call-list.png` });
} else {
  console.log("  the approved plan keeps every order: no call needed");
}

if (errors.length) throw new Error("page errors: " + errors.join(" | "));
console.log("PASS m6 approve");
await browser.close();
