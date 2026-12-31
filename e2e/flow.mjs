// End-to-end check of writing, attribution, review, approval and locking.
// Needs `npm run dev` running against an EMPTY LOCAL database (it leaves test
// records that can't be deleted). Run: npm run test:e2e
import { chromium } from "playwright";
import { execSync } from "node:child_process";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ quiet: true });
if (new URL(process.env.DATABASE_URL).hostname !== "localhost") {
  throw new Error("Refusing to run against a database that isn't on localhost.");
}
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
const PASSWORD = "E2e-Password-123!";
// Line start and end differ by platform.
const LINE_START = process.platform === "darwin" ? "Meta+ArrowLeft" : "Home";
const LINE_END = process.platform === "darwin" ? "Meta+ArrowRight" : "End";

execSync("npx tsx e2e/setup-users.ts", { stdio: "inherit" });
const sql = new pg.Client({ connectionString: process.env.DATABASE_URL });
await sql.connect();
const one = async (query, args) => (await sql.query(query, args)).rows[0];

const browser = await chromium.launch();
const errors = [];
async function signIn(username) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.on("pageerror", (e) => errors.push(`${username}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`${username} console: ${m.text().slice(0, 300)}`));
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL(/dashboard/);
  return page;
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
const ok = (label) => console.log(`  ok  ${label}`);
const expect = async (condition, label) => {
  if (!condition) throw new Error(`FAILED: ${label}`);
  ok(label);
};
const editor = (page) => page.locator('[aria-label="Document text"]');
const saved = (page) => page.getByText("All changes saved").waitFor();

try {
  const qa = await signIn("e2e.qa");
  await qa.goto(`${BASE}/admin/products`);
  await qa.fill('input[name="name"]', "Test Device");
  await qa.fill('input[name="code"]', "TD");
  await qa.check('input[name="hasSoftware"]');
  await qa.click("text=Create product");
  await qa.waitForURL(/design-file/);
  ok("product created, lands on its Design File");
  await shot(qa, "01-design-file");

  const alice = await signIn("alice");
  await alice.goto(`${BASE}/design-file`);
  const ddpRow = alice.locator("li", { hasText: "Design and Development Plan" }).first();
  await ddpRow.getByRole("button", { name: "Start document" }).click();
  await alice.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
  const docUrl = alice.url();
  const docId = docUrl.split("/").pop();
  await editor(alice).getByText("State why this document exists").waitFor();
  await saved(alice);
  ok("plan created from template and synced");

  const bob = await signIn("bob");
  await bob.goto(docUrl);
  await editor(bob).getByText("State why this document exists").waitFor();
  const typeUnder = async (page, heading, text) => {
    await page.locator(`[aria-label="Document text"] h2:text-is("${heading}") + div.guidance + p`).click();
    await page.keyboard.type(text);
    await saved(page);
  };
  await typeUnder(alice, "Purpose", "Plan the development of the test device.");
  await editor(bob).getByText("Plan the development of the test device.").waitFor();
  ok("second person sees the first person's typing live");
  await typeUnder(bob, "Scope", "Covers hardware and firmware.");
  await editor(alice).getByText("Covers hardware and firmware.").waitFor();
  await shot(alice, "02-editor");

  const authors = await sql.query(
    `SELECT u.username, count(*)::int AS n FROM document_updates d JOIN users u ON u.id = d."userId"
     WHERE d."documentId" = $1 GROUP BY 1 ORDER BY 1`,
    [docId]
  );
  await expect(authors.rows.map((r) => r.username).join() === "alice,bob", "each change is logged to its author");

  await alice.reload();
  await editor(alice).getByText("Covers hardware and firmware.").waitFor();
  ok("content survives a reload");

  // Comment
  await alice.locator('[aria-label="Document text"] p', { hasText: "Plan the development" }).click({ clickCount: 3 });
  await alice.getByRole("button", { name: "Comment on selection" }).click();
  await alice.fill('textarea[aria-label="Comment on the selection"]', "Is this wording right?");
  await alice.getByRole("button", { name: "Post" }).click();
  await alice.getByText("Is this wording right?").waitFor();
  ok("comment posted");
  await alice.locator('textarea[aria-label="Comment on the selection"]').waitFor({ state: "detached" });
  await alice.getByRole("tab", { name: "Approval" }).click();

  // Highlights, commenting mode and suggesting mode.
  await editor(alice).locator(".comment-mark", { hasText: "Plan the development" }).waitFor();
  ok("commented text is highlighted");
  await editor(bob).locator(".comment-mark").first().click();
  await bob.getByRole("tab", { name: /Comments/, selected: true }).waitFor();
  ok("clicking a highlight opens its thread");

  await bob.getByLabel("Mode", { exact: true }).selectOption("commenting");
  await expect((await editor(bob).getAttribute("contenteditable")) === "false", "commenting mode can't change text");
  await expect((await bob.getByRole("toolbar").count()) === 0, "commenting mode hides formatting");
  await editor(bob).getByText("Covers hardware and firmware.").click({ clickCount: 3 });
  await bob.getByRole("button", { name: "Comment", exact: true }).click();
  await bob.getByLabel("Comment on the selection").fill("Name the firmware version");
  await bob.getByRole("button", { name: "Post" }).click();
  await editor(alice).locator(".comment-mark", { hasText: "Covers hardware" }).waitFor();
  ok("comment made in commenting mode shows for others");

  const scope = () => editor(alice).locator("p", { hasText: "firmware." });
  const suggestAs = async () => {
    await bob.getByLabel("Mode", { exact: true }).selectOption("suggesting");
    await editor(bob).getByText("hardware and firmware").click();
    await bob.keyboard.press(LINE_START);
    for (let i = 0; i < 7; i++) await bob.keyboard.press("Delete");
    await bob.keyboard.press(LINE_END);
    await bob.keyboard.type(" Also the charger.");
    await bob.keyboard.press("Enter");
    await bob.keyboard.type("A wholly new paragraph.");
    await saved(bob);
    await editor(alice).getByText("A wholly new paragraph.").waitFor();
  };
  await suggestAs();
  await alice.reload();
  await editor(alice).getByText("A wholly new paragraph.").waitFor();
  await expect(
    (await editor(alice).locator("ins.suggest-insertion", { hasText: "wholly new" }).count()) > 0 &&
      (await editor(alice).locator("del.suggest-deletion", { hasText: "Covers" }).count()) === 1,
    "suggested additions and removals stay marked after a reload"
  );
  const suggestions = alice.getByRole("region", { name: "Suggestions" });
  await suggestions.getByText("Bob Reviewer").first().waitFor();
  ok("each suggestion shows who made it");
  await shot(alice, "02b-suggestions");

  await alice.getByRole("tab", { name: "Approval" }).click();
  await alice.getByText("suggested changes waiting").waitFor();
  ok("author is warned that suggestions block submission");

  const clearSuggestions = async (label) => {
    const all = suggestions.getByRole("button", { name: `${label} all` });
    if (await all.count()) await all.click();
    else await suggestions.getByRole("button", { name: label, exact: true }).click();
    await suggestions.waitFor({ state: "detached" });
    await saved(alice);
  };
  await clearSuggestions("Reject");
  await expect(
    (await scope().innerText()).trim() === "Covers hardware and firmware." &&
      (await editor(alice).getByText("wholly new").count()) === 0,
    "rejecting restores the original text"
  );
  await editor(bob).getByText("wholly new").waitFor({ state: "detached" });
  await suggestAs();
  await clearSuggestions("Accept");
  const accepted = await editor(alice).innerText();
  await expect(
    accepted.includes("hardware and firmware. Also the charger.") &&
      accepted.includes("A wholly new paragraph.") &&
      !accepted.includes("Covers") &&
      (await editor(alice).locator("ins, del").count()) === 0,
    "accepting applies the suggested changes"
  );
  await bob.getByLabel("Mode", { exact: true }).selectOption("editing");
  // Put the original sentence back so the rest of the run reads the same.
  await scope().click();
  await alice.keyboard.press(LINE_START);
  await alice.keyboard.type("Covers ");
  await saved(alice);

  // Submit: wrong password first, then right.
  const fill = async () => {
    await alice.selectOption('select[name="reviewerId"]', { label: "Bob Reviewer" });
    await alice.selectOption('select[name="reviewerFunction"]', "Engineering");
    await alice.selectOption('select[name="approverId"]', { label: "Carol Approver" });
    await alice.fill('textarea[name="changeSummary"]', "First issue");
  };
  await fill();
  await alice.fill('input[name="password"]', "wrong-password");
  await alice.click("text=Sign and submit for review");
  await alice.getByText("Incorrect password.").waitFor();
  await expect(
    (await alice.locator('textarea[name="changeSummary"]').inputValue()) === "First issue",
    "wrong password is refused and the form keeps what was typed"
  );
  await alice.fill('input[name="password"]', PASSWORD);
  await alice.click("text=Sign and submit for review");
  await alice.getByText("Submitted by Alice Author").waitFor();
  ok("submitted for review");

  await bob.getByText("Submitted by Alice Author").waitFor();
  await expect((await editor(bob).getAttribute("contenteditable")) === "false", "open editor locks for everyone");
  const before = (await one(`SELECT count(*)::int AS n FROM document_updates WHERE "documentId"=$1`, [docId])).n;

  await bob.goto(`${BASE}/dashboard`);
  await bob.getByText("Your Engineering review").waitFor();
  ok("reviewer sees it on their home page");
  await bob.goto(docUrl);
  await bob.check('input[value="APPROVED"]');
  await bob.fill('input[name="password"]', PASSWORD);
  await bob.click("text=Sign my decision");
  await bob.getByText("Their turn").waitFor();
  ok("reviewer signed; now with the approver");

  const carol = await signIn("carol");
  await carol.goto(docUrl);
  await carol.check('input[value="approve"]');
  await carol.fill('input[name="password"]', PASSWORD);
  await carol.click("text=Sign my decision");
  await carol.getByText("Start Rev. B").waitFor();
  ok("final approval recorded");
  await shot(carol, "03-approved");

  await expect(
    (await one(`SELECT status FROM documents WHERE id=$1`, [docId])).status === "APPROVED",
    "database shows Approved"
  );
  const signed = await one(
    `SELECT count(*)::int AS n FROM e_signatures s JOIN review_rounds r ON r.id = s."entityId" WHERE r."documentId"=$1`,
    [docId]
  );
  await expect(signed.n === 3, "three signatures: author, reviewer, approver");
  await expect(
    (await one(`SELECT count(*)::int AS n FROM document_updates WHERE "documentId"=$1`, [docId])).n === before,
    "no edits landed after submission"
  );
  for (const [label, query] of [
    ["signed content can't be altered", `UPDATE review_rounds SET content='{}' WHERE "documentId"=$1`],
    ["edit log can't be altered", `UPDATE document_updates SET "userId"="userId" WHERE "documentId"=$1`],
    ["documents can't be deleted", `DELETE FROM documents WHERE id=$1`],
  ]) {
    const blocked = await sql.query(query, [docId]).then(() => false, () => true);
    await expect(blocked, label);
  }

  await carol.goto(`${docUrl}/print`);
  await carol.getByText("Plan the development of the test device.").waitFor();
  await expect((await carol.getByText("State why this document exists").count()) === 0, "printed copy omits guidance");
  await expect((await carol.getByText("Final approval").count()) === 1, "printed copy shows the signatures");
  await shot(carol, "04-print");

  await alice.goto(`${docUrl}/history`);
  await alice.locator("article", { hasText: "Bob Reviewer" }).first().waitFor();
  await alice.locator("summary", { hasText: /change/ }).first().click();
  await shot(alice, "05-history");
  await expect(
    (await alice.locator("article ins", { hasText: "Plan the development" }).count()) > 0,
    "history lists the creator's own edits too"
  );

  await alice.goto(docUrl);
  await alice.getByText("Start Rev. B").click();
  await alice.fill('input[name="reason"]', "Add transfer activities");
  await alice.click("text=Open new revision");
  await alice.getByRole("toolbar").waitFor();
  await saved(alice);
  await typeUnder(alice, "Design transfer approach", "Pilot build before release.");
  ok("revision B is editable");

  // Upload an image into the draft.
  await alice.goto(docUrl);
  await saved(alice);
  await editor(alice).getByText("Pilot build before release.").click();
  await alice.keyboard.press("End");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  );
  await alice.locator('input[type="file"][accept^="image"]').setInputFiles({ name: "d.png", mimeType: "image/png", buffer: png });
  await editor(alice).locator('img[src^="/api/assets/"]').waitFor({ state: "attached" });
  await saved(alice);
  ok("image uploaded into the document");

  // Restore the version from before revision B.
  await alice.goto(`${docUrl}/history`);
  alice.once("dialog", (d) => d.accept());
  await alice.locator("article", { hasText: "Bob Reviewer" }).getByRole("link", { name: "Restore" }).click();
  await alice.waitForURL(docUrl);
  await editor(alice).getByText("Pilot build before release.").waitFor({ state: "detached" });
  await saved(alice);
  ok("an earlier version can be restored");

  // Records, inserted into a document, then signed by someone else.
  await alice.goto(`${BASE}/items/user-needs/new`);
  const need = alice.locator('[contenteditable="true"]').first();
  await need.click();
  await alice.keyboard.type("Surgeon can operate it one handed");
  await alice.getByRole("button", { name: /^(Create|Save)/ }).last().click();
  await alice.waitForURL(/items\/user-needs\/[0-9a-f-]{36}/);
  const needUrl = alice.url();
  await alice.goto(docUrl);
  await saved(alice);
  await editor(alice).getByText("Covers hardware and firmware.").click();
  await alice.getByLabel("Insert records as a table").selectOption("USER_NEED");
  await editor(alice).getByText("UN-001").waitFor();
  ok("records can be inserted into a document");

  // Reviewing a new revision: controlled copy and new one side by side.
  await saved(alice);
  // The restored version dated from while suggestions were open, so they're back.
  await suggestions.getByRole("button", { name: "Reject all" }).click();
  await suggestions.waitFor({ state: "detached" });
  await saved(alice);
  await typeUnder(alice, "Design transfer approach", "Transfer is verified by a pilot build.");
  await alice.getByRole("tab", { name: "Approval" }).click();
  await alice.selectOption('select[name="reviewerId"]', { label: "Bob Reviewer" });
  await alice.selectOption('select[name="reviewerFunction"]', "Engineering");
  await alice.selectOption('select[name="approverId"]', { label: "Carol Approver" });
  await alice.fill('textarea[name="changeSummary"]', "Add transfer");
  await alice.fill('input[name="password"]', PASSWORD);
  await alice.click("text=Sign and submit for review");
  await alice.getByText("Submitted by Alice Author").waitFor();
  await bob.goto(docUrl);
  const compare = bob.getByTestId("compare");
  await compare.getByText("Controlled copy: Rev. A").first().waitFor();
  await compare.getByText("For approval: Rev. B").first().waitFor();
  await compare.locator("ins.diffAdded", { hasText: "pilot build" }).first().waitFor();
  ok("reviewer sees old and new side by side with changes coloured");
  await shot(bob, "03b-compare");
  await bob.getByRole("button", { name: "Read and comment" }).click();
  await editor(bob).getByText("pilot build").waitFor();
  ok("reviewer can switch to reading and commenting");

  await carol.goto(needUrl);
  await carol.getByRole("heading", { name: "Documents" }).waitFor();
  ok("record page shows its documents section");

  // Template edits apply to new documents.
  await qa.goto(`${BASE}/templates/eco`);
  await qa.locator('[aria-label="Template text"]').getByText("Change number, requester and date.").click();
  await qa.keyboard.press("End");
  await qa.keyboard.type(" E2E-EDIT");
  await qa.getByRole("button", { name: "Save template" }).click();
  await qa.getByText("Saved", { exact: true }).waitFor();
  await alice.goto(`${BASE}/design-file`);
  await alice.locator("li", { hasText: "Engineering Change Order" }).getByRole("button", { name: "Start document" }).click();
  await alice.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
  await editor(alice).getByText("E2E-EDIT").waitFor();
  ok("edited template is used for new documents");

  // Every page renders.
  const paths = ["/documents", "/design-file/index", "/templates", "/admin/users", "/admin/products", "/audit-log",
    "/exports", "/matrix", "/matrix/gaps", "/items/capas", "/items/capas/new", "/items/risks", `${needUrl.replace(BASE, "")}/history`];
  for (const path of paths) {
    const response = await qa.goto(`${BASE}${path}`);
    if (!response?.ok()) throw new Error(`FAILED: ${path} returned ${response?.status()}`);
  }
  for (const path of ["matrix", "gaps", "dhf", "risk-register"].flatMap((n) => [`${n}/csv`, `${n}/pdf`])) {
    const response = await qa.request.get(`${BASE}/api/exports/${path}`);
    if (!response.ok()) throw new Error(`FAILED: export ${path} returned ${response.status()}`);
  }
  ok("all pages and exports load");

  // A report waits for its protocol.
  await alice.goto(`${BASE}/design-file`);
  await alice
    .locator("li", { hasText: "Functional and Performance Test Report" })
    .getByRole("button", { name: "Start document" })
    .click();
  await alice.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
  await alice.getByText("must be approved before this report can be submitted").waitFor();
  ok("test report is blocked until its protocol is approved");

  // Sent back, rejected, withdrawn, retired.
  const ecoUrl = await (async () => {
    await alice.goto(`${BASE}/design-file`);
    await alice.locator("li", { hasText: "Engineering Change Order" }).getByRole("link").first().click();
    await alice.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
    return alice.url();
  })();
  const ecoId = ecoUrl.split("/").pop();
  const status = async () => (await one(`SELECT status FROM documents WHERE id=$1`, [ecoId])).status;
  const submitEco = async (summary) => {
    await alice.goto(ecoUrl);
    await saved(alice);
    await alice.getByRole("tab", { name: "Approval" }).click();
    await alice.selectOption('select[name="reviewerId"]', { label: "Bob Reviewer" });
    await alice.selectOption('select[name="reviewerFunction"]', "Engineering");
    await alice.selectOption('select[name="approverId"]', { label: "Carol Approver" });
    await alice.fill('textarea[name="changeSummary"]', summary);
    await alice.fill('input[name="password"]', PASSWORD);
    await alice.click("text=Sign and submit for review");
    await alice.getByText("Submitted by Alice Author").waitFor();
  };
  const decide = async (page, value, comment) => {
    await page.goto(ecoUrl);
    await page.check(`input[value="${value}"]`);
    if (comment) await page.fill('textarea[name="comment"]', comment);
    await page.fill('input[name="password"]', PASSWORD);
    await page.click("text=Sign my decision");
  };

  await submitEco("First try");
  await decide(bob, "CHANGES_REQUESTED");
  await bob.getByText("Say what needs to change.").waitFor();
  await decide(bob, "CHANGES_REQUESTED", "Add the impact assessment");
  await bob.getByText("Changes requested").first().waitFor();
  await expect((await status()) === "DRAFT", "a reviewer can send it back, but only with a reason");

  await submitEco("Second try");
  await decide(bob, "APPROVED");
  await bob.getByText("Their turn").waitFor();
  await decide(carol, "reject", "Risk file not referenced");
  await carol.getByText("Rejected by the approver").waitFor();
  await expect((await status()) === "DRAFT", "the final approver can reject back to draft");

  await submitEco("Third try");
  await alice.getByText("Withdraw this submission").click();
  await alice.fill('input[name="reason"]', "Sent too early");
  await alice.click("text=Withdraw to draft");
  await alice.getByRole("toolbar").waitFor();
  await expect((await status()) === "DRAFT", "the submitter can withdraw, and editing reopens");

  await qa.goto(ecoUrl);
  await qa.getByRole("tab", { name: "Approval" }).click();
  const retire = qa.locator("details", { hasText: "Make obsolete" });
  await retire.locator("summary").click();
  await retire.locator('input[name="reason"]').fill("Raised in error");
  await retire.locator('input[name="password"]').fill(PASSWORD);
  await retire.getByRole("button", { name: "Sign and make obsolete" }).click();
  await qa.getByRole("toolbar").waitFor({ state: "detached" });
  await expect((await status()) === "OBSOLETE", "Quality can make a document obsolete");

  // Applicability decision is recorded with its justification.
  await qa.goto(`${BASE}/design-file`);
  const row = qa.locator("li", { hasText: "Engineering Change Order" });
  await row.getByText("Mark not applicable").click();
  await row.getByRole("textbox", { name: "Justification" }).fill("Handled under the change SOP");
  await row.getByRole("button", { name: "Record decision" }).click();
  await row.waitFor({ state: "detached" });
  await qa.goto(`${BASE}/design-file?show=na`);
  await qa.getByText("Handled under the change SOP").waitFor();
  ok("a document can be marked not applicable, with justification");

  // Name a version, search, attach a link.
  await alice.goto(`${docUrl}/history`);
  await alice.getByRole("button", { name: "Name this version" }).first().click();
  await alice.getByLabel("Version name").fill("Before design review");
  await alice.getByRole("button", { name: "Save" }).click();
  await alice.getByText("Before design review").waitFor();
  ok("a version can be named");

  await alice.goto(`${BASE}/dashboard`);
  await alice.waitForLoadState("networkidle");
  await alice.keyboard.press("ControlOrMeta+k");
  await alice.getByLabel("Search documents and records").fill("UN-001");
  await alice.locator("dialog li", { hasText: "UN-001" }).waitFor();
  await alice.keyboard.press("Enter");
  await alice.waitForURL(needUrl);
  ok("search jumps to a record");

  await alice.fill('input[placeholder="e.g. Test fixture drawing"]', "Bench data");
  await alice.fill('input[name="url"]', "javascript://%0aalert(1)");
  await alice.getByRole("button", { name: "Add attachment" }).click();
  const link = alice.getByRole("link", { name: "Bench data" });
  await link.waitFor();
  await expect((await link.getAttribute("href")).startsWith("https://"), "attachment links are web links only");

  const auditor = await signIn("audit");
  await auditor.goto(docUrl);
  await auditor.getByRole("button", { name: "Read and comment" }).click();
  await editor(auditor).getByText("Plan the development").waitFor();
  await expect((await auditor.getByRole("toolbar").count()) === 0, "auditor can read but not edit");

  await alice.goto(`${BASE}/dashboard`);
  await shot(alice, "06-home");
  await alice.emulateMedia({ colorScheme: "dark" });
  await alice.goto(docUrl);
  await alice.evaluate(() => document.documentElement.classList.add("dark"));
  await alice.getByTestId("compare").waitFor();
  await shot(alice, "07-dark-editor");
  await alice.setViewportSize({ width: 390, height: 844 });
  await alice.goto(`${BASE}/design-file`);
  await shot(alice, "08-mobile");
  const overflow = await alice.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await expect(overflow <= 1, "no sideways scrolling on a phone");

  console.log("\nAll checks passed.");
} catch (error) {
  let i = 0;
  for (const context of browser.contexts()) {
    for (const page of context.pages()) if (SHOTS) await page.screenshot({ path: `${SHOTS}/fail-${i++}.png` });
  }
  throw error;
} finally {
  if (errors.length) console.log("\nBrowser errors:\n" + [...new Set(errors)].join("\n"));
  await browser.close();
  await sql.end();
}
