// Tries to break the app: missing permissions, forged requests, bad addresses,
// hostile input, stale pages, and the sync server dying mid-edit. Run after
// flow.mjs (it uses its users and documents). Restarts the sync server itself
// when SYNC_PID_FILE points at it.
import { chromium } from "playwright";
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import crypto from "node:crypto";
import pg from "pg";
import dotenv from "dotenv";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";

dotenv.config({ quiet: true });
if (new URL(process.env.DATABASE_URL).hostname !== "localhost") throw new Error("Local databases only.");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SYNC = process.env.COLLAB_URL ?? "ws://localhost:1234";
const PASSWORD = "E2e-Password-123!";
const sql = new pg.Client({ connectionString: process.env.DATABASE_URL });
await sql.connect();
const one = async (q, a) => (await sql.query(q, a)).rows[0];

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

async function fresh() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on("response", (r) => r.status() >= 500 && serverErrors.push(`${r.status()} ${r.request().method()} ${r.url()}`));
  page.on("pageerror", (e) => serverErrors.push(`page error: ${e.message.slice(0, 200)}`));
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
const editor = (p) => p.locator('[aria-label="Document text"]');
const saved = (p) => p.getByText("All changes saved").waitFor();
const settle = (p) => p.waitForLoadState("networkidle");

async function newDocument(page, title) {
  await page.goto(`${BASE}/design-file`);
  await page.getByPlaceholder("Document title").fill(title);
  await page.getByRole("button", { name: "Create blank document" }).click();
  await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
  await saved(page);
  return page.url();
}
async function submit(page, reviewers = [["Bob Reviewer", "Engineering"]]) {
  await page.getByRole("tab", { name: "Approval" }).click();
  for (const [i, [name, fn]] of reviewers.entries()) {
    if (i > 0) await page.getByRole("button", { name: "Add reviewer" }).click();
    await page.locator('select[name="reviewerId"]').nth(i).selectOption({ label: name });
    await page.locator('select[name="reviewerFunction"]').nth(i).selectOption(fn);
  }
  await page.selectOption('select[name="approverId"]', { label: "Carol Approver" });
  await page.fill('textarea[name="changeSummary"]', "Issue");
  await page.fill('input[name="password"]', PASSWORD);
  await page.click("text=Sign and submit for review");
  await page.getByText(/Submitted by/).waitFor();
}

const docId = (await one(`SELECT id FROM documents ORDER BY code LIMIT 1`)).id;

console.log("\nSigned out");
await attempt("signed-out access", async () => {
  const page = await fresh();
  const open = [];
  for (const path of ["/", "/dashboard", "/documents", `/documents/${docId}`, `/documents/${docId}/print`,
    `/documents/${docId}/history`, "/design-file", "/templates", "/admin/users", "/admin/products", "/audit-log", "/exports", "/matrix", "/items/capas"]) {
    await page.goto(`${BASE}${path}`);
    await settle(page);
    if (!/\/login/.test(page.url())) open.push(path);
  }
  check(open.length === 0, "every page asks signed-out visitors to sign in", open.join(", "));
  const leaks = [];
  for (const path of ["matrix/csv", "matrix/pdf", "gaps/csv", "dhf/csv", "dhf/pdf", "risk-register/csv"]) {
    const r = await page.request.get(`${BASE}/api/exports/${path}`, { maxRedirects: 0 });
    if (r.status() === 200) leaks.push(path);
  }
  const asset = await one(`SELECT id FROM assets LIMIT 1`);
  if (asset && (await page.request.get(`${BASE}/api/assets/${asset.id}`)).status() !== 401) leaks.push("asset");
  check(leaks.length === 0, "no exports or files without signing in", leaks.join(", "));
});

const qa = await signIn("e2e.qa");
const alice = await signIn("alice");
const bob = await signIn("bob");
const audit = await signIn("audit");

console.log("\nRoles");
await attempt("role limits", async () => {
  for (const [page, who, paths] of [
    [alice, "author", ["/admin/users"]],
    [audit, "auditor", ["/admin/users", "/admin/products", "/items/capas/new"]],
  ]) {
    for (const path of paths) {
      await page.goto(`${BASE}${path}`);
      await settle(page);
      check(!page.url().endsWith(path), `${who} is turned away from ${path}`, page.url());
    }
  }
  await audit.goto(`${BASE}/design-file`);
  await settle(audit);
  check((await audit.getByRole("button", { name: /Start document|Create blank/ }).count()) === 0, "auditor has no way to start a document");
  const upload = await audit.request.post(`${BASE}/api/assets`, {
    headers: { origin: BASE },
    multipart: { file: { name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") } },
  });
  check(upload.status() === 403, "auditor can't upload", String(upload.status()));
});

console.log("\nBad addresses");
await attempt("bad addresses", async () => {
  const missing = "00000000-0000-0000-0000-000000000000";
  for (const path of [`/documents/nope`, `/documents/${missing}`, `/documents/${missing}/history`, `/documents/${missing}/print`,
    "/items/nope", "/items/capas/nope", `/items/capas/${missing}/edit`, "/templates/nope", `/documents/${docId}/print?round=nope`,
    `/documents/${docId}/print?at=999999999999999999999`, `/documents/${docId}?restore=999999999999`, "/nope"]) {
    const r = await qa.goto(`${BASE}${path}`);
    await settle(qa);
    const status = r.status();
    const body = await qa.locator("body").innerText();
    const wayBack = (await qa.getByRole("link", { name: /home|development file|back/i }).count()) > 0;
    check(status < 500 && (status !== 404 || wayBack) && !/Application error|digest/i.test(body),
      `${path.replace(missing, ":id").replace(docId, ":doc")} is handled`, `status ${status}, way back: ${wayBack}`);
  }
});

console.log("\nUploads");
await attempt("uploads", async () => {
  const post = (file, origin = BASE) =>
    alice.request.post(`${BASE}/api/assets`, { headers: origin ? { origin } : {}, multipart: { file } });
  const png = { name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") };
  check((await post({ ...png, buffer: Buffer.alloc(4 * 1024 * 1024 + 1) })).status() === 413, "over-size upload is refused clearly");
  check((await post({ ...png, buffer: Buffer.alloc(0) })).status() === 400, "empty upload is refused");
  check((await post(png, "https://evil.example")).status() === 403, "upload from another site is refused");
  const odd = await post(png, "null");
  check(odd.status() === 403, "upload with a null origin is refused without crashing", String(odd.status()));
  const svg = await (await post({ name: "x.svg", mimeType: "image/svg+xml", buffer: Buffer.from("<svg onload=alert(1)>") })).json();
  const served = await alice.request.get(`${BASE}${svg.url}`);
  check(/^attachment/.test(served.headers()["content-disposition"]), "script-capable files download instead of opening");
});

console.log("\nSync server");
await attempt("sync server", async () => {
  const url = await newDocument(alice, "Sync abuse target");
  const id = url.split("/").pop();
  const other = (await one(`SELECT id FROM documents WHERE id<>$1 LIMIT 1`, [id])).id;
  const session = async (username) =>
    (await one(`SELECT s.id, s."userId" FROM sessions s JOIN users u ON u.id=s."userId" WHERE u.username=$1 ORDER BY s."createdAt" DESC LIMIT 1`, [username]));
  const token = (claims, secret = process.env.SESSION_SECRET) => {
    const body = Buffer.from(JSON.stringify({ ...claims, exp: Date.now() + 60_000 })).toString("base64url");
    return `${body}.${crypto.createHmac("sha256", secret).update(body).digest("base64url")}`;
  };
  const tryWrite = (name, auth) =>
    new Promise((resolve) => {
      const doc = new Y.Doc();
      let done = false;
      const finish = (result) => {
        if (done) return;
        done = true;
        setTimeout(() => provider.destroy(), 100);
        resolve(result);
      };
      const provider = new HocuspocusProvider({
        url: SYNC, name, document: doc, token: auth,
        onAuthenticationFailed: () => finish("refused"),
        onSynced: () => {
          const p = new Y.XmlElement("paragraph");
          p.insert(0, [new Y.XmlText("intruder")]);
          doc.getXmlFragment("default").push([p]);
          setTimeout(() => finish("connected"), 700);
        },
      });
      setTimeout(() => finish("timeout"), 5000);
    });
  const count = async (d = id) => (await one(`SELECT count(*)::int n FROM document_updates WHERE "documentId"=$1`, [d])).n;
  const a = await session("alice");
  const aud = await session("audit");
  const claims = { documentId: id, userId: a.userId, sessionId: a.id };

  let before = await count();
  check((await tryWrite(id, "garbage")) !== "connected", "garbage token is refused");
  check((await tryWrite(id, token(claims, "x".repeat(40)))) !== "connected", "token signed with the wrong key is refused");
  check((await tryWrite(other, token(claims))) !== "connected", "a token for one document can't open another");
  await tryWrite(id, token({ documentId: id, userId: aud.userId, sessionId: aud.id }));
  await tryWrite(id, token({ ...claims, userId: aud.userId }));
  check((await count()) === before, "no write gets through from forged, mismatched or auditor tokens");
  await editor(alice).locator("p").first().click();
  await alice.keyboard.type("Real content.");
  await saved(alice);
  await submit(alice);
  before = await count();
  await tryWrite(id, token(claims));
  check((await count()) === before, "a submitted document can't be written to directly");
});

console.log("\nStale pages and double actions");
await attempt("double clicking Start", async () => {
  await alice.goto(`${BASE}/design-file`);
  await settle(alice);
  const before = (await one(`SELECT count(*)::int n FROM documents`)).n;
  await alice.locator("li").getByRole("button", { name: "Start document" }).first().dblclick();
  await alice.waitForURL(/\/documents\//);
  await alice.waitForTimeout(1500);
  const made = (await one(`SELECT count(*)::int n FROM documents`)).n - before;
  check(made === 1, "double-clicking Start makes one document", `${made} created`);
});
await attempt("review withdrawn while the reviewer is looking", async () => {
  const url = await newDocument(alice, "Withdraw race");
  await editor(alice).locator("p").first().click();
  await alice.keyboard.type("Some content.");
  await saved(alice);
  await submit(alice);
  await bob.goto(url);
  await bob.getByRole("button", { name: "Read and comment" }).click().catch(() => {});
  await bob.check('input[value="APPROVED"]');
  await bob.fill('input[name="password"]', PASSWORD);
  await alice.getByText("Withdraw this submission").click();
  await alice.fill('input[name="reason"]', "oops");
  await alice.click("text=Withdraw to draft");
  await alice.getByRole("toolbar").waitFor();
  await bob.waitForTimeout(3000);
  const button = bob.getByRole("button", { name: "Sign my decision" });
  if (await button.count()) await button.click();
  await bob.waitForTimeout(1500);
  const n = (await one(`SELECT count(*)::int n FROM e_signatures s JOIN review_rounds r ON r.id=s."entityId" WHERE r."documentId"=$1 AND s.meaning='REVIEWED'`, [url.split("/").pop()])).n;
  check(n === 0, "a withdrawn review can't be signed from an old page");
});
await attempt("two reviewers at the same moment", async () => {
  const url = await newDocument(alice, "Two reviewers");
  await editor(alice).locator("p").first().click();
  await alice.keyboard.type("Some content.");
  await saved(alice);
  await submit(alice, [["Bob Reviewer", "Engineering"], ["Quinn Admin", "Quality"]]);
  for (const page of [bob, qa]) {
    await page.goto(url);
    await page.check('input[value="APPROVED"]');
    await page.fill('input[name="password"]', PASSWORD);
  }
  await Promise.all([bob, qa].map((p) => p.getByRole("button", { name: "Sign my decision" }).dblclick()));
  await bob.waitForTimeout(2500);
  const id = url.split("/").pop();
  const status = (await one(`SELECT status FROM documents WHERE id=$1`, [id])).status;
  const sigs = (await one(`SELECT count(*)::int n FROM e_signatures s JOIN review_rounds r ON r.id=s."entityId" WHERE r."documentId"=$1 AND s.meaning='REVIEWED'`, [id])).n;
  check(status === "PENDING_APPROVAL" && sigs === 2, "both sign once each and it moves to approval", `${status}, ${sigs} signatures`);
});

console.log("\nHostile input");
await attempt("script in text fields", async () => {
  let dialogs = 0;
  for (const page of [alice, qa]) page.on("dialog", (d) => (dialogs++, d.dismiss()));
  const bad = `"><img src=x onerror=alert(1)><script>alert(2)</script>`;
  const url = await newDocument(alice, bad);
  await editor(alice).locator("p").first().click();
  await alice.keyboard.type(bad);
  await saved(alice);
  await editor(alice).locator("p").first().click({ clickCount: 3 });
  await alice.getByRole("button", { name: "Comment on selection" }).click();
  await alice.getByLabel("Comment on the selection").fill(bad);
  await alice.getByRole("button", { name: "Post" }).click();
  await alice.waitForTimeout(800);
  for (const path of [url, `${url}/print`, `${url}/history`, `${BASE}/documents`, `${BASE}/design-file`, `${BASE}/audit-log`]) {
    await qa.goto(path);
    await settle(qa);
  }
  check(dialogs === 0, "pasted script never runs", `${dialogs} dialogs`);
  const sideways = await qa.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await qa.goto(`${BASE}/design-file`);
  const long = await newDocument(alice, "Averyveryveryveryverylongunbrokentitle".repeat(5));
  for (const path of [long, `${BASE}/design-file`, `${BASE}/documents`, `${BASE}/dashboard`]) {
    await alice.goto(path);
    await settle(alice);
    const over = await alice.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(over <= 1, `very long title doesn't break ${new URL(path).pathname.slice(0, 20)}`, `${over}px sideways`);
  }
  check(sideways <= 1, "audit log with long entries doesn't scroll sideways", `${sideways}px`);
});
await attempt("formulas in exports", async () => {
  await alice.goto(`${BASE}/items/user-needs/new`);
  await alice.locator('[contenteditable="true"]').first().click();
  await alice.keyboard.type(`=HYPERLINK("http://evil.example","click")`);
  await alice.getByRole("button", { name: /^(Create|Save)/ }).last().click();
  await alice.waitForURL(/items\/user-needs\/[0-9a-f-]{36}/);
  const bad = [];
  for (const name of ["matrix", "dhf", "gaps", "risk-register"]) {
    const csv = await (await alice.request.get(`${BASE}/api/exports/${name}/csv`)).text();
    if (/(^|,|\n)"?=HYPERLINK/.test(csv)) bad.push(name);
  }
  check(bad.length === 0, "spreadsheet formulas are neutralised in CSV exports", bad.join(", "));
});

console.log("\nLosing the sync server");
await attempt("sync server restart while editing", async () => {
  if (!process.env.SYNC_PID_FILE) return console.log("  skip (no SYNC_PID_FILE)");
  await newDocument(alice, "Outage");
  await editor(alice).locator("p").first().click();
  await alice.keyboard.type("Before outage. ");
  await saved(alice);
  execSync(`kill $(cat ${process.env.SYNC_PID_FILE}) 2>/dev/null || true`);
  execSync(`lsof -ti tcp:${new URL(SYNC).port} -sTCP:LISTEN | xargs kill 2>/dev/null || true`);
  await alice.waitForTimeout(1500);
  const warned = await alice.getByText(/Connecting|Offline/).count();
  check(warned > 0, "the editor says it lost the connection");
  const editable = await editor(alice).getAttribute("contenteditable");
  if (editable === "true") await alice.keyboard.type("During outage. ");
  await alice.waitForTimeout(500);
  const status = await alice.getByRole("status").first().innerText();
  check(editable === "false" || /not saved/i.test(status), "it never claims unsent typing is saved", status);
  const child = spawn("npx", ["tsx", "collab/server.ts"], { detached: true, stdio: ["ignore", fs.openSync("collab.log", "a"), fs.openSync("collab.log", "a")] });
  child.unref();
  fs.writeFileSync(process.env.SYNC_PID_FILE, String(child.pid));
  await saved(alice);
  await editor(alice).locator("p").first().click();
  await alice.keyboard.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
  await alice.keyboard.type("After.");
  await saved(alice);
  await alice.reload();
  await editor(alice).getByText("After.").waitFor();
  const text = await editor(alice).innerText();
  check(text.includes("Before outage.") && text.includes("After.") && (editable === "false" || text.includes("During outage.")),
    "nothing typed is lost after the server comes back", JSON.stringify(text.slice(0, 120)));
});

console.log("\nNumbering, renaming and revisions");
await attempt("numbers and names", async () => {
  const first = await newDocument(alice, "Numbered one");
  const second = await newDocument(alice, "Numbered two");
  const code = async (url) => (await one(`SELECT code FROM documents WHERE id=$1`, [url.split("/").pop()])).code;
  const [a, b] = [await code(first), await code(second)];
  check(Number(b.split("-").pop()) === Number(a.split("-").pop()) + 1, "document numbers count up automatically", `${a}, ${b}`);
  await alice.getByRole("button", { name: "Rename" }).click();
  await alice.keyboard.type("Renamed by hand");
  await alice.keyboard.press("Enter");
  await alice.waitForTimeout(1200);
  await alice.reload();
  check((await alice.getByLabel("Document title").inputValue()) === "Renamed by hand", "a draft can be renamed and the name sticks");
  check((await code(second)) === b, "renaming keeps the number");
  await alice.getByLabel("Document title").fill("   ");
  await alice.getByLabel("Document title").press("Enter");
  await alice.waitForTimeout(1000);
  check((await one(`SELECT title FROM documents WHERE code=$1`, [b])).title === "Renamed by hand", "a blank name is refused");
  check((await alice.getByText("Rev. A", { exact: true }).count()) > 0, "a new document is Rev. A");
});

console.log("\nTraceability between documents");
await attempt("linking documents", async () => {
  await newDocument(alice, "Trace source");
  await newDocument(alice, "Trace target");
  const src = (await one(`SELECT id, code FROM documents WHERE title='Trace source'`));
  const dst = (await one(`SELECT id, code FROM documents WHERE title='Trace target'`));
  const live = async () => (await one(`SELECT count(*)::int n FROM document_links WHERE "removedAt" IS NULL`)).n;
  await alice.goto(`${BASE}/matrix?view=documents`);
  await settle(alice);
  const row = alice.locator(`tr[data-code="${src.code}"]`);
  await row.getByRole("button", { name: `Add: ${src.code} traces to` }).click();
  const dialog = alice.getByRole("dialog", { name: `${src.code} traces to` });
  await dialog.getByLabel("Find a document").fill("Trace target");
  await dialog.getByRole("checkbox").check();
  await row.getByRole("link", { name: dst.code }).waitFor();
  await dialog.getByRole("button", { name: "Done" }).click();
  check((await live()) === 1, "a link can be made from the matrix");
  await alice.locator(`tr[data-code="${dst.code}"]`).getByRole("link", { name: src.code }).waitFor();
  check(true, "the other document shows it as traced from");
  await alice.locator(`tr[data-code="${dst.code}"]`).getByRole("button", { name: `Add: ${dst.code} traces to` }).click();
  const back = alice.getByRole("dialog", { name: `${dst.code} traces to` });
  await back.getByLabel("Find a document").fill("Trace source");
  check((await back.getByRole("checkbox").count()) === 0, "the reverse link isn't offered, so no loops");
  await back.getByRole("button", { name: "Done" }).click();

  await alice.goto(`${BASE}/documents/${src.id}`);
  await alice.getByRole("tab", { name: "Links (1)" }).click();
  await alice.getByRole("link", { name: dst.code }).waitFor();
  check(true, "the document page shows its links");
  const csv = await (await alice.request.get(`${BASE}/api/exports/document-trace/csv`)).text();
  check(csv.split("\n").some((l) => l.startsWith(`${src.code},`) && l.includes(dst.code)), "links appear in the CSV export");
  await alice.getByRole("button", { name: `Remove link to ${dst.code}` }).click();
  await alice.getByRole("tab", { name: "Links", exact: true }).waitFor();
  check((await live()) === 0, "a link can be removed");
  const kept = await one(`SELECT count(*)::int n FROM document_links WHERE "sourceId"=$1 AND "removedAt" IS NOT NULL AND "removedById" IS NOT NULL`, [src.id]);
  check(kept.n === 1, "the removed link is kept on record with who removed it");
  for (const [label, q] of [["deleted", `DELETE FROM document_links`], ["rewritten", `UPDATE document_links SET "targetId"="sourceId"`]]) {
    check(await sql.query(q).then(() => false, () => true), `link history can't be ${label}`);
  }
  await audit.goto(`${BASE}/matrix?view=documents`);
  await settle(audit);
  check((await audit.getByRole("button", { name: /^Add:/ }).count()) === 0, "auditor can see the matrix but not change it");
  await alice.setViewportSize({ width: 390, height: 844 });
  await alice.goto(`${BASE}/matrix?view=documents`);
  await settle(alice);
  const over = await alice.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(over <= 1, "the matrix fits a phone (the table scrolls inside its panel)", `${over}px`);
  if (process.env.SHOTS_DIR) {
    await alice.setViewportSize({ width: 1440, height: 900 });
    await alice.goto(`${BASE}/matrix?view=documents`);
    await settle(alice);
    await alice.locator("tr[data-code]").first().getByRole("button", { name: /^Add:/ }).first().click();
    await alice.getByRole("dialog").getByRole("checkbox").first().check();
    await alice.waitForTimeout(1200);
    await alice.screenshot({ path: `${process.env.SHOTS_DIR}/matrix-picker.png` });
    await alice.getByRole("dialog").getByRole("button", { name: "Done" }).click();
    await alice.screenshot({ path: `${process.env.SHOTS_DIR}/matrix.png` });
  }
  await alice.setViewportSize({ width: 1280, height: 860 });
});

console.log("\nSigned out mid-edit");
await attempt("session ends while editing", async () => {
  const temp = await signIn("alice");
  await newDocument(temp, "Expiry");
  await sql.query(`UPDATE sessions SET "lastActivityAt" = now() - interval '2 hours' WHERE "userId" = (SELECT id FROM users WHERE username='alice')`);
  await editor(temp).locator("p").first().click();
  await temp.keyboard.type("Typed after expiry");
  await temp.waitForTimeout(2500);
  const status = await temp.getByRole("status").first().innerText().catch(() => "");
  check(!/All changes saved/.test(status), "expired session never shows as saved", status);
  check(/sign|log/i.test(status), "it tells the person to sign in again", status);
});

console.log("\nAccounts");
const admin = await signIn("e2e.qa");
const stamp = Date.now().toString().slice(-6);
const newbie = `new${stamp}`;
await attempt("new user and forced password change", async () => {
  await admin.goto(`${BASE}/admin/users`);
  await admin.fill('input[name="username"]', newbie);
  await admin.fill('input[name="fullName"]', "New Person");
  await admin.fill('input[name="email"]', `${newbie}@example.test`);
  await admin.selectOption('form:has(input[name="temporaryPassword"]) select[name="role"]', "AUTHOR");
  await admin.fill('input[name="temporaryPassword"]', "Temp-Password-1!");
  await admin.getByRole("button", { name: /Create/ }).click();
  await admin.getByRole("cell", { name: newbie, exact: true }).waitFor();
  const page = await signIn(newbie, "Temp-Password-1!");
  check(page.url().endsWith("/change-password"), "temporary password must be changed first");
  await page.goto(`${BASE}/documents`);
  await settle(page);
  check(page.url().endsWith("/change-password"), "can't skip the change by typing an address");
  const r = await page.request.get(`${BASE}/api/exports/matrix/csv`, { maxRedirects: 0 });
  check(r.status() !== 200, "no exports on a temporary password", String(r.status()));
  const up = await page.request.post(`${BASE}/api/assets`, { headers: { origin: BASE }, multipart: { file: { name: "a.png", mimeType: "image/png", buffer: Buffer.from("x") } } });
  check(up.status() === 403, "no uploads on a temporary password", String(up.status()));
  await page.goto(`${BASE}/change-password`);
  await page.fill('input[name="currentPassword"]', "Temp-Password-1!");
  await page.fill('input[name="newPassword"]', "Temp-Password-1!");
  await page.fill('input[name="confirmNewPassword"]', "Temp-Password-1!");
  await page.locator("form button[type=submit]").first().click();
  await page.waitForTimeout(1200);
  check(page.url().endsWith("/change-password"), "the temporary password can't be kept as the new one");
  await page.fill('input[name="currentPassword"]', "Temp-Password-1!");
  await page.fill('input[name="newPassword"]', PASSWORD);
  await page.fill('input[name="confirmNewPassword"]', PASSWORD);
  await page.locator("form button[type=submit]").first().click();
  await page.waitForURL(/security-questions/);
  check(true, "then security questions are asked for");
});
await attempt("username typed with capitals", async () => {
  const page = await fresh();
  await page.goto(`${BASE}/login`);
  await page.fill("#username", " Alice ");
  await page.fill("#password", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForTimeout(1500);
  check(/dashboard/.test(page.url()), "sign-in forgives capitals and stray spaces in the username");
});
await attempt("protecting administrators", async () => {
  await admin.goto(`${BASE}/admin/users`);
  const myId = (await one(`SELECT id FROM users WHERE username='e2e.qa'`)).id;
  // Forge the request the disabled controls would send.
  const row = admin.locator("tr", { hasText: newbie });
  await row.locator('form:has(button:text("Deactivate")) input[name="userId"]').evaluate((el, v) => (el.value = v), myId);
  await row.getByRole("button", { name: "Deactivate" }).click();
  const confirm = admin.getByRole("button", { name: /^Yes|Confirm/ });
  if (await confirm.count()) await confirm.first().click();
  await admin.waitForTimeout(1500);
  check((await one(`SELECT "isActive" a FROM users WHERE id=$1`, [myId])).a, "an admin can't deactivate their own account, even by forging the request");
  await sql.query(`UPDATE users SET "isActive"=true WHERE id=$1`, [myId]);
  const again = await signIn("e2e.qa");
  await again.goto(`${BASE}/admin/users`);
  const other = again.locator("tr", { hasText: newbie });
  await other.locator('select[name="role"]').locator("xpath=..").locator('input[name="userId"]').evaluate((el, v) => (el.value = v), myId);
  await other.locator('select[name="role"]').selectOption("AUTHOR");
  await again.waitForTimeout(1500);
  check((await one(`SELECT role FROM users WHERE id=$1`, [myId])).role === "ADMIN", "an admin can't demote themselves, even by forging the request");
  await sql.query(`UPDATE users SET role='ADMIN' WHERE id=$1`, [myId]);
});
await attempt("forgotten password", async () => {
  await admin.goto(`${BASE}/admin/users`);
  const row = admin.locator("tr", { hasText: newbie });
  check((await row.getByText(/Reset password|New password/i).count()) > 0, "an admin can give someone a new password if they forget theirs");
});
await attempt("lockout", async () => {
  const page = await fresh();
  await page.goto(`${BASE}/login`);
  for (let i = 0; i < 6; i++) {
    await page.fill("#username", "bob");
    await page.fill("#password", "wrong");
    await page.click("button[type=submit]");
    await page.waitForTimeout(400);
  }
  await page.fill("#password", PASSWORD);
  await page.fill("#username", "bob");
  await page.click("button[type=submit]");
  await page.waitForTimeout(1200);
  const text = await page.locator("body").innerText();
  check(!/dashboard/.test(page.url()) && /locked/i.test(text), "five wrong passwords lock the account");
  check(/\d+ minutes|until/i.test(text), "the lock message says how long");
  await sql.query(`UPDATE users SET "lockedUntil"=NULL, "failedLoginCount"=0 WHERE username='bob'`);
});

console.log(`\n${failures} failed checks`);
if (serverErrors.length) console.log("Server or page errors:\n" + [...new Set(serverErrors)].slice(0, 20).join("\n"));
await browser.close();
await sql.end();
process.exit(failures || serverErrors.length ? 1 : 0);
