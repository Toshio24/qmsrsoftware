// Every record type end to end, then the ways a record can be damaged.
// Run after flow.mjs (it uses its users and product).
import { chromium } from "playwright";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ quiet: true });
if (new URL(process.env.DATABASE_URL).hostname !== "localhost") throw new Error("Local databases only.");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "E2e-Password-123!";
const sql = new pg.Client({ connectionString: process.env.DATABASE_URL });
await sql.connect();
const one = async (q, a) => (await sql.query(q, a)).rows[0];

const TYPES = [
  "risks", "user-needs", "design-inputs", "design-outputs", "risk-controls", "verification", "validation",
  "suppliers", "supplier-audits", "capas", "nonconformances", "complaints", "internal-audits",
  "management-reviews", "training-records", "equipment",
];

const browser = await chromium.launch();
const serverErrors = [];
let failures = 0;
const check = (condition, label, detail = "") => {
  console.log(`  ${condition ? "ok  " : "FAIL"} ${label}${!condition && detail ? ` -> ${detail}` : ""}`);
  if (!condition) failures++;
};
const attempt = async (label, fn) => {
  try {
    await fn();
  } catch (error) {
    check(false, label, error.message.split("\n").slice(0, 3).join(" | "));
  }
};
async function signIn(username) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on("response", (r) => r.status() >= 500 && serverErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`));
  page.on("pageerror", (e) => serverErrors.push(`page error: ${e.message.slice(0, 200)}`));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL(/dashboard/);
  return page;
}
const settle = (p) => p.waitForLoadState("networkidle");
const RECORD = /\/items\/[a-z-]+\/[0-9a-f-]{36}$/;
const idOf = (url) => url.split("/").pop();

/** Fill every field of the open record form with something valid. */
async function fill(page, text = "Sample") {
  const form = page.locator("form", { has: page.getByRole("button", { name: /^(Create|Save new version)$/ }) });
  for (const box of await form.locator('[contenteditable="true"]').all()) {
    await box.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(`${text} paragraph`);
  }
  for (const input of await form.locator("input:visible").all()) {
    const type = await input.getAttribute("type");
    const name = await input.getAttribute("name");
    if (!name || name === "rows" || name === "cols") continue;
    if (type === "text") await input.fill(`${text} ${name}`);
    else if (type === "number") await input.fill("3");
    else if (type === "date") await input.fill("2026-03-15");
    else if (type === "checkbox") await input.check();
  }
  for (const select of await form.locator("select:visible").all()) {
    const name = await select.getAttribute("name");
    if (name === "linkType" || name === "targetItemId") continue;
    await select.selectOption({ index: 1 });
  }
  return form;
}
async function create(page, slug, text) {
  await page.goto(`${BASE}/items/${slug}/new`);
  await settle(page);
  await fill(page, text);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL(RECORD);
  return page.url();
}
async function sign(page, label, button, password = PASSWORD) {
  const box = page.locator("details", { has: page.getByText(label, { exact: true }) });
  if ((await box.getAttribute("open")) === null) await box.locator("summary").click();
  await box.locator('input[name="password"]').fill(password);
  await box.getByRole("button", { name: button, exact: true }).click();
}
const status = async (url) => (await one(`SELECT status FROM trace_items WHERE id=$1`, [idOf(url)])).status;
const becomes = async (url, want) => {
  for (let i = 0; i < 40 && (await status(url)) !== want; i++) await new Promise((r) => setTimeout(r, 200));
  return (await status(url)) === want;
};

const alice = await signIn("alice");
const carol = await signIn("carol");
const audit = await signIn("audit");

console.log("\nEvery record type: create, view, edit, history");
const made = {};
for (const slug of TYPES) {
  await attempt(slug, async () => {
    made[slug] = await create(alice, slug, "First");
    await alice.getByRole("heading", { level: 1 }).waitFor();
    await alice.goto(`${made[slug]}/edit`);
    await settle(alice);
    await fill(alice, "Second");
    await alice.getByRole("button", { name: "Save new version" }).click();
    await alice.waitForURL(made[slug]);
    const row = await one(`SELECT "currentVersionNo" v, title FROM trace_items WHERE id=$1`, [idOf(made[slug])]);
    check(row.v === 2 && /Second/.test(row.title), `${slug}: create, edit, new version`, JSON.stringify(row));
    await alice.goto(`${made[slug]}/history`);
    await alice.getByText("Version 1 —").waitFor();
    await alice.getByText("Version 2 —").waitFor();
    const body = await alice.locator("main").innerText();
    if (/\[object|undefined|Invalid Date|NaN|<p>/.test(body)) check(false, `${slug}: history reads cleanly`, body.slice(0, 200));
    for (const view of ["list", "board", "grid"]) {
      await alice.goto(`${BASE}/items/${slug}?view=${view}`);
      await alice.getByText(/Second/).first().waitFor();
    }
  });
}

console.log("\nDates and derived values");
await attempt("dates", async () => {
  await alice.goto(made["equipment"]);
  await alice.getByText("Mar 15, 2026").first().waitFor();
  check(true, "a date shows as the day that was entered");
  const risk = await one(`SELECT "rpnInitial" r, "severityInitial" s, "probabilityInitial" p FROM risk_item_versions WHERE "traceItemId"=$1 AND "versionNumber"=2`, [idOf(made.risks)]);
  check(risk.r === risk.s * risk.p, "risk score is severity × probability", JSON.stringify(risk));
});

console.log("\nBad input");
await attempt("validation", async () => {
  await alice.goto(`${BASE}/items/user-needs/new`);
  await settle(alice);
  await alice.getByLabel("Source").fill("Keep me");
  await alice.getByRole("button", { name: "Create", exact: true }).click();
  await alice.getByRole("alert").filter({ hasText: "required" }).waitFor();
  check(true, "an empty required text box is refused");
  check((await alice.getByLabel("Source").inputValue()) === "Keep me", "a refused form keeps what was typed");
  await alice.locator('[contenteditable="true"]').first().click();
  await alice.keyboard.type("     ");
  await alice.getByRole("button", { name: "Create", exact: true }).click();
  await alice.waitForTimeout(1200);
  check(alice.url().endsWith("/new"), "spaces don't count as filling a required box");

  await alice.goto(`${BASE}/items/suppliers/new`);
  await settle(alice);
  await fill(alice);
  await alice.getByLabel("Qualification date").fill("9999-12-31");
  await alice.getByRole("button", { name: "Create", exact: true }).click();
  await alice.getByRole("alert").filter({ hasText: "future" }).waitFor();
  check(true, "an absurd date gets a message, not a crash");

  await alice.goto(`${BASE}/items/supplier-audits/new`);
  await settle(alice);
  await fill(alice);
  for (const [value, why] of [["1e400", "huge"], ["2.5", "fractional"]]) {
    await alice.locator("#score").evaluate((el, v) => { el.removeAttribute("type"); el.form.noValidate = true; el.value = v; }, value);
    await alice.getByRole("button", { name: "Create", exact: true }).click();
    await alice.getByRole("alert").filter({ hasText: /number|large/ }).waitFor();
    check(true, `a ${why} score gets a message, not a crash`);
  }

  await alice.goto(`${BASE}/items/suppliers/new`);
  await settle(alice);
  await fill(alice);
  await alice.locator("#name").evaluate((el) => (el.value = "x".repeat(5000)));
  await alice.getByRole("button", { name: "Create", exact: true }).click();
  await alice.getByRole("alert").filter({ hasText: "too long" }).waitFor();
  check(true, "an enormous name is refused");
});

console.log("\nHostile text");
await attempt("script injection", async () => {
  await alice.goto(`${BASE}/items/complaints/new`);
  await settle(alice);
  await fill(alice);
  const payload = `<p onclick="window.__x=1">hi<img src=x onerror="window.__x=1"><script>window.__x=1</script><a href="javascript:window.__x=1">l</a><iframe src="//evil.test"></iframe><svg/onload=window.__x=1></p><img/src=x/onerror=window.__x=1>`;
  await alice.locator('input[type="hidden"][name="description"]').evaluate((el, v) => (el.value = v), payload);
  await alice.getByRole("button", { name: "Create", exact: true }).click();
  await alice.waitForURL(RECORD);
  await carol.goto(alice.url());
  await carol.waitForTimeout(800);
  const bad = await carol.locator(".rich-content").first().evaluate((el) => ({
    ran: Boolean(window.__x),
    tags: [...el.querySelectorAll("img,script,iframe,svg")].length,
    handlers: [...el.querySelectorAll("*")].flatMap((n) => [...n.attributes]).filter((a) => /^on|javascript:/i.test(`${a.name} ${a.value}`)).length,
  }));
  check(!bad.ran && bad.tags === 0 && bad.handlers === 0, "a forged field can't run script in a reviewer's browser", JSON.stringify(bad));
  await alice.goto(`${alice.url()}/edit`);
  await settle(alice);
  check(!(await alice.evaluate(() => window.__x)), "nor when it is opened for editing");
  // Old records may already hold markup: the same guard applies on the way out.
  await sql.query(`INSERT INTO complaint_versions SELECT (jsonb_populate_record(v, jsonb_build_object('id', gen_random_uuid(), 'versionNumber', 99, 'description', $2::text))).* FROM complaint_versions v WHERE "traceItemId"=$1 LIMIT 1`, [idOf(made.complaints), payload]);
  await sql.query(`UPDATE trace_items SET "currentVersionNo"=99 WHERE id=$1`, [idOf(made.complaints)]);
  await carol.goto(made.complaints);
  await carol.waitForTimeout(800);
  check(!(await carol.evaluate(() => window.__x)), "stored markup is cleaned when shown");
});

console.log("\nStatus and signatures");
await attempt("signing", async () => {
  const url = await create(alice, "capas", "Signing");
  await alice.goto(url);
  check((await alice.getByText("Approve this record").count()) === 0, "an author can't approve");
  await carol.goto(url);
  await sign(carol, "Approve this record", "Sign & Approve", "nope");
  await carol.getByText("Incorrect password.").waitFor();
  check((await status(url)) === "DRAFT", "a wrong password signs nothing");
  await sign(carol, "Approve this record", "Sign & Approve");
  check(await becomes(url, "APPROVED"), "approver can approve");
  await carol.reload();
  const options = await carol.getByLabel("Status", { exact: true }).locator("option").allInnerTexts();
  check(options.join() === "Approved,Obsolete,Retired", "an approved record can only be taken out of use", options.join());
  await sign(carol, "Sign as reviewed (doesn't change status)", "Sign as Reviewed");
  await carol.getByText("Reviewed", { exact: true }).waitFor();
  await sign(carol, "Sign as reviewed (doesn't change status)", "Sign as Reviewed");
  await carol.getByText("already signed").waitFor();
  check(true, "the same signature isn't recorded twice");
  await sign(carol, "Mark this record effective", "Sign & Mark Effective");
  check(await becomes(url, "EFFECTIVE"), "approved record can be made effective");

  await alice.goto(`${url}/edit`);
  await settle(alice);
  check(/must be signed again/.test(await alice.locator("main").innerText()), "editing warns that signatures are needed again");
  await fill(alice, "Changed");
  await alice.getByRole("button", { name: "Save new version" }).click();
  check(await becomes(url, "DRAFT"), "editing a signed record sends it back to draft");
});

await attempt("signing a stale page", async () => {
  const url = await create(alice, "capas", "Race");
  await carol.goto(url);
  await settle(carol);
  await alice.goto(`${url}/edit`);
  await settle(alice);
  await fill(alice, "Changed");
  await alice.getByRole("button", { name: "Save new version" }).click();
  await alice.waitForURL(url);
  await sign(carol, "Approve this record", "Sign & Approve");
  await carol.waitForTimeout(1500);
  // The approval, if it lands, must be on the version now current.
  const signed = await one(
    `SELECT v."versionNumber" n FROM e_signatures s JOIN capa_versions v ON v.id = s."entityId" WHERE v."traceItemId"=$1`,
    [idOf(url)]
  ).catch(() => undefined);
  check(!signed || signed.n === 2, "a signature never lands on text that was replaced", JSON.stringify(signed));
});

await attempt("two editors", async () => {
  const url = await create(alice, "equipment", "Shared");
  const other = await signIn("bob");
  await alice.goto(`${url}/edit`);
  await other.goto(`${url}/edit`);
  await settle(alice);
  await settle(other);
  await alice.locator("#assetTag").fill("from alice");
  await alice.getByRole("button", { name: "Save new version" }).click();
  await alice.waitForURL(url);
  await other.locator("#assetTag").fill("from bob");
  await other.getByRole("button", { name: "Save new version" }).click();
  await other.getByRole("alert").filter({ hasText: "while you were editing" }).waitFor();
  check((await other.locator("#assetTag").inputValue()) === "from bob", "the second editor is warned and keeps their text");
  const kept = await one(`SELECT "assetTag" t FROM equipment_versions v JOIN trace_items i ON i.id=v."traceItemId" AND i."currentVersionNo"=v."versionNumber" WHERE i.id=$1`, [idOf(url)]);
  check(kept.t === "from alice", "the first save isn't silently overwritten", kept.t);
  await other.context().close();
});

await attempt("retiring", async () => {
  const url = await create(alice, "design-inputs", "Retire");
  const code = (await one(`SELECT "humanCode" c FROM trace_items WHERE id=$1`, [idOf(url)])).c;
  await alice.getByLabel("Status", { exact: true }).selectOption("RETIRED");
  await alice.waitForTimeout(800);
  check((await status(url)) === "DRAFT", "picking a status does nothing until confirmed with the button");
  await alice.getByRole("button", { name: "Change status" }).click();
  check(await becomes(url, "RETIRED"), "a record can be retired");
  await alice.getByText("(permanent)").waitFor();
  check((await alice.getByRole("link", { name: "Edit (new version)" }).count()) === 0, "a retired record offers no editing");
  await alice.goto(`${url}/edit`);
  await alice.waitForURL(url);
  check(true, "nor by typing the edit address");
  await carol.goto(url);
  check((await carol.locator("summary", { hasText: "Approve" }).count()) === 0, "a retired record can't be signed");
  const next = await create(alice, "design-inputs", "Retire");
  const reused = (await one(`SELECT "humanCode" c FROM trace_items WHERE id=$1`, [idOf(next)])).c;
  check(reused === code, "the freed number is used by the next one", `${code} then ${reused}`);
});

console.log("\nNumbering under load");
await attempt("simultaneous creates", async () => {
  const pages = [await signIn("alice"), await signIn("bob"), await signIn("e2e.qa")];
  for (const slug of ["design-inputs", "nonconformances"]) {
    for (const p of pages) {
      await p.goto(`${BASE}/items/${slug}/new`);
      await settle(p);
      await fill(p, "Parallel");
    }
    await Promise.all(pages.map((p) => p.getByRole("button", { name: "Create", exact: true }).click()));
    await Promise.all(pages.map((p) => p.waitForURL(RECORD)));
    const codes = [];
    for (const p of pages) codes.push((await one(`SELECT "humanCode" c FROM trace_items WHERE id=$1`, [idOf(p.url())])).c);
    check(new Set(codes).size === 3, `${slug}: three people creating at once get three numbers`, codes.join());
  }
  for (const p of pages) await p.context().close();
});

console.log("\nExtras on a record");
await attempt("attachments, fields, links", async () => {
  const need = await create(alice, "user-needs", "Linked");
  const input = await create(alice, "design-inputs", "Linked");
  await alice.getByPlaceholder("e.g. Test fixture drawing").fill("Drawing");
  await alice.locator('input[name="url"]').fill("javascript:alert(1)");
  await alice.getByRole("button", { name: "Add attachment" }).click();
  await alice.getByRole("link", { name: "Drawing" }).waitFor();
  const href = await alice.getByRole("link", { name: "Drawing" }).getAttribute("href");
  check(href.startsWith("https://"), "a script address can't be attached as a link", href);
  await alice.locator('form:has(input[name="label"]) input[name="label"]').fill("Shelf life");
  await alice.locator('form:has(input[name="label"]) [name="value"]').fill("2 years");
  await alice.locator('form:has(input[name="label"]) button[type="submit"]').click();
  await alice.getByText("2 years").waitFor();
  check(true, "custom field added");
  const linkForm = alice.locator('form:has(select[name="targetItemId"])');
  await linkForm.locator('select[name="linkType"]').selectOption("DERIVED_FROM");
  await linkForm.locator('select[name="targetItemId"]').selectOption(idOf(need));
  await linkForm.locator('button[type="submit"]').click();
  await alice.getByText("This item is derived from").waitFor();
  check(true, "trace link added");
  await alice.goto(`${BASE}/matrix?view=table`);
  await settle(alice);
  check(/UN-\d+/.test(await alice.locator("main").innerText()), "the link shows in the records table");
  await alice.goto(input);
  while (await alice.getByRole("button", { name: "Remove", exact: true }).count()) {
    const before = await alice.getByRole("button", { name: "Remove", exact: true }).count();
    await alice.getByRole("button", { name: "Remove", exact: true }).first().click();
    await alice.waitForFunction((n) => [...document.querySelectorAll("main button")].filter((b) => b.textContent.trim() === "Remove").length < n, before);
  }
  const left = await one(
    `SELECT (SELECT count(*) FROM attachments WHERE "traceItemId"=$1 AND status='ACTIVE') + (SELECT count(*) FROM custom_fields WHERE "traceItemId"=$1 AND status='ACTIVE') + (SELECT count(*) FROM trace_links WHERE "sourceItemId"=$1 AND status='ACTIVE') AS n`,
    [idOf(input)]
  );
  check(Number(left.n) === 0, "each can be removed, after a confirmation", String(left.n));
});

await attempt("actions right after creating", async () => {
  for (let i = 0; i < 12; i++) {
    await create(alice, "design-inputs", `Quick ${i}`);
    await alice.getByPlaceholder("e.g. Test fixture drawing").fill("Drawing");
    await alice.locator('input[name="url"]').fill("example.com");
    await alice.getByRole("button", { name: "Add attachment" }).click();
    await alice.getByRole("link", { name: "Drawing" }).waitFor();
  }
  check(true, "twelve records in a row each take an attachment straight away");
});

await attempt("saving from the matrix", async () => {
  for (const title of ["Loop source", "Loop target"]) {
    await alice.goto(`${BASE}/design-file`);
    await alice.getByPlaceholder("Document title").fill(title);
    await alice.getByRole("button", { name: "Create blank document" }).click();
    await alice.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
  }
  const code = (await one(`SELECT code FROM documents WHERE title='Loop source' ORDER BY "createdAt" DESC LIMIT 1`)).code;
  for (let i = 0; i < 12; i++) {
    await alice.goto(`${BASE}/matrix?view=documents`);
    await settle(alice);
    const row = alice.locator(`tr[data-code="${code}"]`);
    await row.getByRole("button", { name: `Add: ${code} traces to` }).click();
    const dialog = alice.getByRole("dialog", { name: `${code} traces to` });
    await dialog.getByLabel("Find a document").fill("Loop target");
    await dialog.getByRole("checkbox").first().click();
    await row.locator("a").first().waitFor();
    await dialog.getByRole("button", { name: "Done" }).click();
    await row.getByRole("button", { name: /^Remove link/ }).click();
    await row.getByRole("button", { name: /^Remove link/ }).waitFor({ state: "detached" });
  }
  check(true, "linking and unlinking twelve times never stalls");
});

console.log("\nFolders");
await attempt("folders", async () => {
  await alice.goto(`${BASE}/items/suppliers`);
  await settle(alice);
  await alice.getByRole("button", { name: "New folder" }).click();
  await alice.getByPlaceholder("Folder name").fill("Critical");
  await alice.getByRole("button", { name: "Create", exact: true }).click();
  await alice.getByRole("link", { name: "Critical" }).waitFor();
  await alice.getByRole("combobox", { name: /^Folder for/ }).first().selectOption({ label: "Critical" });
  await alice.waitForTimeout(1200);
  await alice.getByRole("link", { name: "Critical" }).first().click();
  await alice.waitForURL(/folder=/);
  await alice.getByRole("combobox", { name: /^Folder for/ }).first().waitFor();
  check(true, "a record can be filed in a folder");
  await alice.goto(`${BASE}/items/suppliers`);
  await alice.getByRole("button", { name: "Delete Critical" }).click();
  await alice.getByRole("link", { name: "Critical" }).waitFor({ state: "detached" });
  check((await alice.getByRole("combobox", { name: /^Folder for/ }).count()) > 0, "deleting a folder keeps its records");
});

console.log("\nRead-only auditor");
await attempt("auditor", async () => {
  await audit.goto(made["design-outputs"]);
  await settle(audit);
  const controls = await audit.locator("main form, main input, main select, main a:has-text('Edit (new version)')").count();
  check(controls === 0, "auditor sees records with no editing controls", String(controls));
});

console.log(`\n${failures} failed checks`);
if (serverErrors.length) console.log("Server or page errors:\n" + [...new Set(serverErrors)].slice(0, 20).join("\n"));
await browser.close();
await sql.end();
process.exit(failures || serverErrors.length ? 1 : 0);
