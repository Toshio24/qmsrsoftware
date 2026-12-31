// Attacks on sign-in, sessions and signatures, plus the quieter ways a record or
// report can end up wrong. Run after flow.mjs (it uses its users and product).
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
const count = async (q, a) => Number((await one(`SELECT count(*) n FROM ${q}`, a)).n);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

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
async function fresh(width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on("response", (r) => r.status() >= 500 && serverErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`));
  page.on("pageerror", (e) => serverErrors.push(`page error: ${e.message.slice(0, 200)}`));
  page.on("dialog", (d) => d.accept());
  return page;
}
async function signIn(username, password = PASSWORD) {
  const page = await fresh();
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
  await page.waitForURL(/dashboard|change-password/);
  return page;
}
const settle = (p) => p.waitForLoadState("networkidle");
const RECORD = /\/items\/[a-z-]+\/[0-9a-f-]{36}$/;
const idOf = (url) => url.split("/").pop();
const user = (name) => one(`SELECT * FROM users WHERE username=$1`, [name]);

async function newUserNeed(page, text) {
  await page.goto(`${BASE}/items/user-needs/new`);
  await settle(page);
  const form = page.locator("form", { has: page.getByRole("button", { name: "Create", exact: true }) });
  for (const box of await form.locator('[contenteditable="true"]').all()) {
    await box.click();
    await page.keyboard.type(text);
  }
  for (const input of await form.locator('input[type="text"]:visible').all()) {
    const name = await input.getAttribute("name");
    if (name && !/^(customField|attachment)/.test(name)) await input.fill(text);
  }
  for (const select of await form.locator("select:visible").all()) {
    if (!["linkType", "targetItemId"].includes(await select.getAttribute("name"))) await select.selectOption({ index: 1 });
  }
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.waitForURL(RECORD);
  return page.url();
}
async function openSign(page, label) {
  const box = page.locator("details", { has: page.getByText(label, { exact: true }) });
  if ((await box.getAttribute("open")) === null) await box.locator("summary").click();
  await box.locator('input[name="password"]').fill(PASSWORD);
  return box;
}

const alice = await signIn("alice");
const carol = await signIn("carol");
const qa = await signIn("e2e.qa");

console.log("\nSignatures");
await attempt("forged signature meaning", async () => {
  const url = await newUserNeed(carol, "Carol wrote this");
  // Rewrite what the Approve button sends, so the signature claims to be the author's.
  await carol.route("**/*", (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const body = request.postData();
    return route.continue({ postData: body.replace('"APPROVED","APPROVED"', '"APPROVED","AUTHORED"') });
  });
  const box = await openSign(carol, "Approve this record");
  await box.getByRole("button", { name: "Sign & Approve" }).click();
  await wait(2500);
  await carol.unroute("**/*");
  const row = await one(`SELECT status FROM trace_items WHERE id=$1`, [idOf(url)]);
  check(row.status === "DRAFT", "an author can't approve their own record by altering the request", row.status);
});

await attempt("parallel signing", async () => {
  const url = await newUserNeed(alice, "Signed twice at once");
  const tabs = [carol, await carol.context().newPage()];
  const buttons = [];
  for (const tab of tabs) {
    await tab.goto(url);
    await settle(tab);
    const box = await openSign(tab, "Sign as reviewed (doesn't change status)");
    buttons.push(box.getByRole("button", { name: "Sign as Reviewed" }));
  }
  await Promise.all(buttons.map((b) => b.click()));
  await wait(2500);
  const n = await count(`e_signatures s JOIN user_need_versions v ON v.id=s."entityId" WHERE v."traceItemId"=$1`, [idOf(url)]);
  check(n === 1, "signing the same version from two tabs records one signature", `${n}`);
  await tabs[1].close();
});

console.log("\nPassword guessing");
const unlock = () => sql.query(`UPDATE users SET "failedLoginCount"=0, "lockedUntil"=NULL`);
await attempt("parallel guesses", async () => {
  await unlock();
  const pages = await Promise.all(Array.from({ length: 16 }, () => fresh()));
  for (const [i, p] of pages.entries()) {
    await p.goto(`${BASE}/login`);
    await p.fill("#username", "bob");
    await p.fill("#password", `guess-${i}-xxxxxxx`);
  }
  const before = await count(`audit_log WHERE "reasonForChange" LIKE 'Wrong password%'`);
  await Promise.all(pages.map((p) => p.click("button[type=submit]")));
  await wait(5000);
  const tried = (await count(`audit_log WHERE "reasonForChange" LIKE 'Wrong password%'`)) - before;
  check(tried <= 5, "16 guesses at once get no more than 5 tries", `${tried} passwords were checked`);
  check(Boolean((await user("bob")).lockedUntil), "the account is locked afterwards");
  await Promise.all(pages.map((p) => p.context().close()));
});

await attempt("lock expiry", async () => {
  await sql.query(`UPDATE users SET "failedLoginCount"=5, "lockedUntil"=now() at time zone 'utc' - interval '1 minute' WHERE username='bob'`);
  const p = await fresh();
  await p.goto(`${BASE}/login`);
  await p.fill("#username", "bob");
  await p.fill("#password", "one-typo-after-waiting");
  await p.click("button[type=submit]");
  await p.getByText("Invalid username or password.").waitFor();
  const bob = await user("bob");
  check(!bob.lockedUntil, "one typo after a lock expires doesn't lock again", `count ${bob.failedLoginCount}`);
  await unlock();
});

console.log("\nSessions");
await attempt("password change", async () => {
  await unlock();
  const old = await signIn("bob");
  const current = await signIn("bob");
  await current.goto(`${BASE}/change-password`);
  await current.fill("#currentPassword", PASSWORD);
  await current.fill("#newPassword", "Another-Password-456!");
  await current.fill("#confirmNewPassword", "Another-Password-456!");
  await current.click("button[type=submit]");
  await current.waitForURL(/dashboard/);
  await old.goto(`${BASE}/dashboard`);
  check(/login/.test(old.url()), "changing a password signs out that person's other sessions", old.url());
  await current.goto(`${BASE}/dashboard`);
  check(/dashboard/.test(current.url()), "and keeps the one that changed it", current.url());
  await sql.query(
    `UPDATE users SET "passwordHash"=(SELECT "passwordHash" FROM users WHERE username='alice'), "forcePasswordReset"=false WHERE username='bob'`
  );
});

await attempt("deactivate", async () => {
  const bob = await signIn("bob");
  await qa.goto(`${BASE}/admin/users?showDeactivated=1`);
  const row = qa.getByRole("row", { name: /Bob Reviewer/ });
  await row.getByRole("button", { name: "Deactivate" }).click();
  await row.getByRole("button", { name: /^(Reactivate|Activate)$/ }).waitFor();
  await row.getByRole("button", { name: /^(Reactivate|Activate)$/ }).click();
  await row.getByRole("button", { name: "Deactivate" }).waitFor();
  await bob.goto(`${BASE}/dashboard`);
  check(/login/.test(bob.url()), "a deactivated then reactivated account has to sign in again", bob.url());
});

console.log("\nBad addresses");
for (const path of [
  "/audit-log?action=nonsense",
  "/audit-log?actor=a&actor=b",
  "/audit-log?page=-4",
  "/audit-log?page=999999",
  "/items/user-needs?folder=nope&view=list&sort=zz",
  "/matrix?focus=nope&type=nope",
  "/documents/nope",
  "/documents/nope/history",
]) {
  const response = await qa.goto(`${BASE}${path}`);
  check(response.status() < 500, `${path} doesn't crash`, `${response.status()}`);
}

console.log("\nCoverage");
await attempt("retired cover", async () => {
  const need = await newUserNeed(alice, "Need covered by an input");
  const input = await one(`SELECT id FROM users WHERE username='alice'`);
  const product = await one(`SELECT "productId" p FROM trace_items WHERE id=$1`, [idOf(need)]);
  const gapCount = async () => {
    await qa.goto(`${BASE}/matrix/gaps`);
    return (await qa.locator("main").innerText()).includes((await one(`SELECT "humanCode" c FROM trace_items WHERE id=$1`, [idOf(need)])).c);
  };
  await sql.query(
    `INSERT INTO trace_items (id,"itemType","humanCode",title,status,"currentVersionNo","createdById","productId","createdAt")
     VALUES ('cov-input','DESIGN_INPUT','DI-99.1','x','RETIRED',1,$1,$2,now())`,
    [input.id, product.p]
  );
  await sql.query(
    `INSERT INTO trace_links (id,"sourceItemId","targetItemId","linkType","createdById","createdAt")
     VALUES ('cov-link','cov-input',$1,'DERIVED_FROM',$2,now())`,
    [idOf(need), input.id]
  );
  check(await gapCount(), "a need covered only by a retired input still counts as a gap");
});

console.log("\nHalf-filled rows");
await attempt("custom field", async () => {
  await alice.goto(`${BASE}/items/user-needs/new`);
  await settle(alice);
  const before = await count(`trace_items`);
  const form = alice.locator("form", { has: alice.getByRole("button", { name: "Create", exact: true }) });
  for (const box of await form.locator('[contenteditable="true"]').all()) {
    await box.click();
    await alice.keyboard.type("text");
  }
  for (const input of await form.locator('input[type="text"]:visible').all()) {
    const name = await input.getAttribute("name");
    if (name && !/^(customField|attachment)/.test(name)) await input.fill("text");
  }
  for (const select of await form.locator("select:visible").all()) {
    if (!["linkType", "targetItemId"].includes(await select.getAttribute("name"))) await select.selectOption({ index: 1 });
  }
  const add = form.getByRole("button", { name: /add .*field/i });
  await add.click();
  await form.locator('input[name="customFieldLabel"]').first().fill("Shelf life");
  await alice.getByRole("button", { name: "Create", exact: true }).click();
  await wait(2000);
  check((await count(`trace_items`)) === before, "a field with a name but no value is pointed out, not silently dropped", alice.url());
});

console.log("\nOpen documents");
const documentText = (p) => p.locator('[aria-label="Document text"]');
async function newDocument(page, title) {
  await page.goto(`${BASE}/design-file`);
  await page.getByPlaceholder("Document title").fill(title);
  await page.getByRole("button", { name: "Create blank document" }).click();
  await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
  await page.getByText("All changes saved").waitFor();
  return page.url();
}
/** Sends the editor a paste or drop carrying files and, optionally, text. */
const give = (page, kind, files, text) =>
  documentText(page).evaluate(
    (el, { kind, files, text }) => {
      const data = new DataTransfer();
      for (const [name, type, base64] of files) {
        data.items.add(new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], name, { type }));
      }
      if (text) data.setData("text/plain", text);
      const box = el.getBoundingClientRect();
      const event =
        kind === "paste"
          ? new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
          : new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true, clientX: box.x + 5, clientY: box.y + 5 });
      el.dispatchEvent(event);
      return event.defaultPrevented;
    },
    { kind, files, text }
  );
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

await attempt("paste and drop", async () => {
  await newDocument(alice, "Pasting");
  await documentText(alice).click();
  await give(alice, "paste", [["picture-of-cells.png", "image/png", PNG]], "Cell A\tCell B");
  await wait(1200);
  check(
    /Cell A/.test(await documentText(alice).innerText()) && (await documentText(alice).locator("img").count()) === 0,
    "pasting from a spreadsheet gives the text, not a picture of it"
  );
  await give(alice, "paste", [["shot.png", "image/png", PNG]]);
  await documentText(alice).locator('img[src^="/api/assets/"]').waitFor();
  check(true, "a pasted screenshot is uploaded");
  const kept = await give(alice, "drop", [["report.pdf", "application/pdf", Buffer.from("%PDF-1.4 test").toString("base64")]]);
  check(kept, "dropping a PDF doesn't send the browser away from the document");
  await documentText(alice).locator('a[href^="/api/assets/"]', { hasText: "report.pdf" }).waitFor();
  check(true, "a dropped file becomes a link to the uploaded copy");
});

await attempt("deactivated reader", async () => {
  await unlock();
  const url = await newDocument(alice, "Still watching");
  const bob = await signIn("bob");
  await bob.goto(url);
  await bob.getByText("All changes saved").waitFor();
  await sql.query(`DELETE FROM sessions WHERE "userId"=(SELECT id FROM users WHERE username='bob')`);
  await wait(7000);
  await documentText(alice).click();
  await alice.keyboard.type("written after bob was signed out");
  await alice.getByText("All changes saved").waitFor();
  await wait(1500);
  check(
    !(await documentText(bob).innerText()).includes("written after"),
    "a signed-out tab stops receiving other people's changes"
  );
});

console.log("\nExports and headers");
await attempt("exports", async () => {
  for (const name of ["matrix", "risk-register", "dhf", "gaps", "document-trace"]) {
    const response = await qa.context().request.get(`${BASE}/api/exports/${name}/csv`);
    const body = await response.body();
    check(response.status() === 200 && body.subarray(0, 3).toString("hex") === "efbbbf", `${name} CSV opens correctly in Excel`);
  }
  const pdf = await qa.context().request.get(`${BASE}/api/exports/dhf/pdf`);
  check(pdf.status() === 200 && (await pdf.body()).includes("DejaVu"), "PDFs use a font that has ≤, ≥ and Ω");
  const page = await qa.context().request.get(`${BASE}/dashboard`);
  check(page.headers()["x-frame-options"] === "DENY", "other sites can't frame the app");
});

console.log("\nAdmin screens and unsaved work");
await attempt("role dropdown", async () => {
  await qa.goto(`${BASE}/admin/users`);
  await settle(qa);
  const select = qa.locator("tr", { hasText: "Alice Author" }).locator('select[name="role"]');
  for (const role of ["QA", "AUTHOR"]) {
    await select.selectOption(role);
    await wait(1500);
    check((await select.inputValue()) === role && (await user("alice")).role === role, `the role box keeps showing ${role} after saving it`, await select.inputValue());
  }
});
await attempt("product saved", async () => {
  await qa.goto(`${BASE}/admin/products`);
  await settle(qa);
  const panel = qa.locator("main details").first();
  await panel.locator("summary").click();
  await panel.locator('input[name="deviceClass"]').fill("FDA Class II");
  await panel.getByRole("button", { name: "Save changes" }).click();
  await panel.getByText("Saved.").waitFor();
  check(true, "saving a product says so");
});
for (const [what, open, box] of [
  ["a template", async () => {
    await qa.goto(`${BASE}/templates`);
    await qa.locator("main ul a").first().click();
  }, '[aria-label="Template text"]'],
  ["a record", () => qa.goto(`${BASE}/items/capas/new`), 'main [contenteditable="true"]'],
]) {
  await attempt(`unsaved ${what}`, async () => {
    await open();
    await settle(qa);
    await qa.locator(box).first().click();
    await qa.keyboard.type("not saved yet");
    if (what === "a template") {
      check((await qa.getByRole("button", { name: "Comment on selection" }).count()) === 0, "templates offer no comment button");
    }
    const here = qa.url();
    let asked = "";
    qa.removeAllListeners("dialog");
    qa.once("dialog", (d) => ((asked = d.message()), d.dismiss()));
    await qa.locator('a[href="/dashboard"]').first().click();
    await wait(800);
    check(/hasn't been saved/.test(asked) && qa.url() === here, `leaving ${what} half written asks first, and Cancel stays`, qa.url());
    qa.once("dialog", (d) => d.accept());
    await qa.locator('a[href="/dashboard"]').first().click();
    await qa.waitForURL(/dashboard/);
    check(true, "and OK leaves");
    qa.on("dialog", (d) => d.accept());
  });
}

console.log(`\nServer errors: ${serverErrors.length}`);
serverErrors.forEach((e) => console.log(`  ${e}`));
console.log(`${failures} failed`);
await browser.close();
await sql.end();
process.exit(failures || serverErrors.length ? 1 : 0);
