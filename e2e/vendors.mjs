// Vendors: add, score, compare, warn, and their documents.
// Run after flow.mjs, which creates the product.
import { chromium } from "playwright";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ quiet: true });
if (new URL(process.env.DATABASE_URL).hostname !== "localhost") throw new Error("Local databases only.");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
const sql = new pg.Client({ connectionString: process.env.DATABASE_URL.split("?")[0] });
await sql.connect();

let failed = 0;
const check = (condition, label, detail = "") => {
  if (!condition) failed++;
  console.log(`  ${condition ? "ok  " : "FAIL"} ${label}${condition ? "" : ` ${detail}`}`);
};
const browser = await chromium.launch();
const errors = [];
const signIn = async (username) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", "E2e-Password-123!");
  await page.click('button[type="submit"]');
  await page.waitForURL(/dashboard/);
  return page;
};
const page = await signIn("alice");
const shot = async (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const body = () => page.locator("main").innerText();

const add = async (name, kind) => {
  await page.goto(`${BASE}/vendors`);
  await page.fill('input[name="name"]', name);
  await page.selectOption('select[name="kind"]', kind);
  await page.getByRole("button", { name: "Add vendor" }).click();
  await page.waitForURL(/vendors\/[0-9a-f-]{36}/);
  return page.url();
};
const acme = await add("Acme Devices", "CDMO");
check((await body()).includes("No ISO 13485 certificate on file"), "a new vendor lists what is missing");

const save = async () => {
  await page.getByRole("button", { name: "Save assessment" }).click();
  await page.getByText("Saved.", { exact: true }).waitFor();
  await page.waitForTimeout(700);
};
for (const key of ["quality", "regulatory", "experience", "design", "change", "ownership", "capacity", "cost"]) {
  await page.selectOption(`select[name="score:${key}"]`, "4");
}
await page.fill('input[name="answer:isoNumber"]', "MD 12345");
await page.fill('input[name="answer:isoExpiry"]', "2020-01-01");
await page.selectOption('select[name="answer:changeNotice"]', "Yes");
await save();
await page.reload();
check((await body()).includes("Score 80 of 100"), "scores are weighted to 80 of 100");
check((await body()).includes("certificate has expired"), "an expired certificate is flagged");
check((await page.inputValue('input[name="answer:isoNumber"]')) === "MD 12345", "answers are kept");
check((await body()).includes("Version 2 saved by"), "each save is a version");

await page.fill('input[name="answer:isoExpiry"]', "2090-01-01");
await page.fill('input[name="answer:agreementSigned"]', "2026-06-01");
await save();
check(!(await body()).includes("certificate has expired"), "the warning clears when fixed");

// Two people editing: the second save must not overwrite the first.
const other = await signIn("e2e.qa");
await other.goto(acme);
await page.goto(acme);
await page.fill('textarea[name="answer:notes"]', "first");
await save();
await other.fill('textarea[name="answer:notes"]', "second");
await other.getByRole("button", { name: "Save assessment" }).click();
await other.getByText("Someone else saved this vendor").waitFor();
check(true, "a stale save is refused");

await page.getByRole("button", { name: "New quality agreement" }).click();
await page.waitForURL(/documents\//);
await page.getByText("Change notification").first().waitFor();
check(/QMS-QA-001/.test(await body()), "the quality agreement is numbered and has its template");
await page.goto(acme);
check((await body()).includes("QMS-QA-001 Quality Agreement: Acme Devices"), "and is listed on the vendor");

// The audit checklist.
const openChecklist = () => page.getByText("Audit this vendor (checklist)").click();
await openChecklist();
const ratings = page.locator('select[name^="rating:"]');
const count = await ratings.count();
check(count === 23, "the checklist has 23 lines", String(count));
await page.fill('input[name="auditDate"]', "2026-05-20");
for (let i = 1; i < count; i++) await ratings.nth(i).selectOption("Meets");
await page.getByRole("button", { name: "Save audit" }).click();
await page.waitForTimeout(800);
check((await body()).includes("No supplier audit recorded"), "an unanswered line stops the save");
await ratings.nth(0).selectOption("Major gap");
await ratings.nth(1).selectOption("Minor gap");
await ratings.nth(2).selectOption("Minor gap");
await ratings.nth(3).selectOption("Not applicable");
await page.fill('input[name="note:0"]', "Certificate excludes molding <b>x</b>");
const live = await page.locator("main p[aria-live]").innerText();
check(live.includes("Score 91 of 100") && live.includes("Do not approve"), "the score shows while answering", live);
await shot(page, "checklist");
await page.getByRole("button", { name: "Save audit" }).click();
await page.getByText("audit on 2026-05-20, score 91, has gaps to fix").waitFor();
check((await body()).includes("Gaps from the last audit need corrective action"), "gaps show as still missing");
await page.locator('a[href^="/items/supplier-audits/"]').first().click();
await page.waitForURL(/supplier-audits\/[0-9a-f-]{36}/);
await page.getByText("Certificate excludes molding").first().waitFor();
const record = await body();
check(record.includes("Major gap: ISO 13485 certificate") && record.indexOf("Major gap:") < record.indexOf("Meets:"), "the audit record lists gaps first");
check(record.includes("<b>x</b>"), "a note is shown as typed, not as formatting");
await shot(page, "audit-record");

// A later clean audit clears the warning.
await page.goto(acme);
await openChecklist();
await page.fill('input[name="auditDate"]', "2026-08-01");
for (let i = 0; i < count; i++) await ratings.nth(i).selectOption("Meets");
await page.getByRole("button", { name: "Save audit" }).click();
await page.getByText("audit on 2026-08-01, score 100").waitFor();
const after = await body();
check(!after.includes("No supplier audit recorded") && !after.includes("Gaps from the last audit"), "a clean audit clears the warnings");

await add("Bolt Manufacturing", "CMO");
await page.selectOption('select[name="score:quality"]', "2");
await save();
await page.goto(`${BASE}/vendors?view=compare`);
const names = await page.locator("tbody tr td:first-child a").allInnerTexts();
check(names[0] === "Acme Devices" && names[1] === "Bolt Manufacturing", "ranked by score", String(names));
check((await body()).includes("(incomplete)"), "a partial scorecard says so");
await shot(page, "vendors");
await page.goto(`${BASE}/vendors?kind=CMO`);
check(!(await body()).includes("Acme Devices"), "filtered by kind");

// The tracking list.
await page.goto(acme);
await page.selectOption('select[name="answer:stage"]', "Contacted");
await page.fill('input[name="answer:email"]', "sales@acme.example");
await page.fill('input[name="answer:followUp"]', "2020-02-01");
await page.fill('input[name="answer:nextStep"]', "Send NDA");
await save();
await page.fill('textarea[name="summary"]', "Sent intro email.");
await page.getByRole("button", { name: "Add to log" }).click();
await page.getByText("Sent intro email.").first().waitFor();
check((await page.inputValue('textarea[name="summary"]')) === "", "the contact form clears after logging");
await page.goto(`${BASE}/vendors`);
const list = await body();
check(list.includes("sales@acme.example") && list.includes("Send NDA"), "the list shows email and next step");
check(list.includes("(overdue)"), "a missed follow-up is flagged");
check((await page.locator("tbody tr").first().innerText()).includes("Acme"), "due follow-ups come first");
check((await page.locator('a[href="mailto:sales@acme.example"]').count()) === 1, "the email is clickable");
await shot(page, "tracking");
await page.goto(`${BASE}/vendors?stage=Contacted`);
check((await page.locator("tbody tr").count()) === 1, "filtered by stage");
const csv = await (await page.request.get(`${BASE}/api/exports/vendors/csv`)).text();
check(csv.includes("sales@acme.example") && csv.includes("Contacted"), "the list downloads as CSV");

await page.goto(`${BASE}/vendors`);
await page.getByRole("button", { name: "Start the SOP" }).click();
await page.waitForURL(/documents\//);
await page.goto(`${BASE}/vendors`);
check((await body()).includes("Open QMS-SOP-SC-001"), "the SOP is offered once, then opened");
await page.goto(`${BASE}/design-file`);
check(!(await body()).includes("Supplier Qualification"), "supplier documents stay out of the design file");

await page.goto(acme);
await shot(page, "vendor");
const audit = await signIn("audit");
await audit.goto(acme);
check((await audit.getByRole("button", { name: /Save assessment|New / }).count()) === 0, "an auditor can't save or create");
check(await audit.locator('select[name="score:quality"]').isDisabled(), "an auditor can't edit");
await audit.goto(`${BASE}/vendors`);
check((await audit.getByRole("button", { name: /Add vendor|Start/ }).count()) === 0, "an auditor can't add");
await audit.goto(`${BASE}/vendors/00000000-0000-0000-0000-000000000000`);
check((await audit.locator("body").innerText()).includes("doesn’t exist"), "an unknown vendor is not found");

check(errors.filter((e) => !e.includes("404")).length === 0, "no script errors", errors.join(" | "));
console.log(`${failed} failed`);
await browser.close();
await sql.end();
process.exit(failed ? 1 : 0);
