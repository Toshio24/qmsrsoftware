// The path from a document's tables to the trace matrix: sync, map, board and
// records. Run after flow.mjs, which creates the product.
import { chromium } from "playwright";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ quiet: true });
if (new URL(process.env.DATABASE_URL).hostname !== "localhost") throw new Error("Local databases only.");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
const sql = new pg.Client({ connectionString: process.env.DATABASE_URL.split("?")[0] });
await sql.connect();
const count = async (q) => Number((await sql.query(q)).rows[0].count);

let failed = 0;
const check = (condition, label, detail = "") => {
  if (!condition) failed++;
  console.log(`  ${condition ? "ok  " : "FAIL"} ${label}${condition ? "" : ` ${detail}`}`);
};

const browser = await chromium.launch();
const errors = [];
const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
const page = await context.newPage();
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("dialog", (d) => d.accept());
const shot = async (name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

await page.goto(`${BASE}/login`);
await page.fill("#username", "alice");
await page.fill("#password", "E2e-Password-123!");
await page.click('button[type="submit"]');
await page.waitForURL(/dashboard/);

await page.goto(`${BASE}/design-file`);
await page.locator("li", { hasText: "Product Requirements" }).first().getByRole("button", { name: "Start document" }).click();
await page.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
const docUrl = page.url();
const editor = page.locator('[aria-label="Document text"][contenteditable="true"]');
await editor.waitFor();
await page.getByText("All changes saved").waitFor();

// Fills the first empty rows of the table whose header holds `column`.
const fill = async (column, lines) => {
  const table = editor.locator("table", { has: page.locator(`th p:text-is("${column}")`) });
  for (const [r, cells] of lines.entries()) {
    for (const [c, value] of cells.entries()) {
      if (!value) continue;
      await table.locator("tr").nth(r + 1).locator("td").nth(c).locator("p").click();
      await page.keyboard.type(value);
    }
  }
};
await fill("User need", [
  ["UN-A", "Surgeons can rotate the device with one hand", "Surgeon interview"],
  ["UN-B", "Nurses can clean it between cases", "Site visit"],
]);
await fill("Requirement", [
  ["DI-A", "Rotation torque is at most 2 Nm", "Measured on 10 units", "UN-A"],
  ["DI-B", "Survives 500 wipe cycles", "No damage", "UN-B, UN-Z9"],
]);
await page.getByText("All changes saved").waitFor();

const sync = async () => {
  await page.getByRole("tab", { name: /^Links/ }).click();
  await page.getByRole("button", { name: "Sync to trace matrix" }).click();
};
await sync();
await page.getByText("New records (4)").waitFor();
check(await page.getByText("New links (2)").isVisible(), "preview lists the links");
check(await page.getByText("UN-Z9").first().isVisible(), "preview names a reference that matches nothing");
check((await count("select count(*) from record_sources")) === 0, "previewing writes nothing");
await shot("t1-preview");
await page.getByRole("button", { name: /^Apply/ }).click();
await page.getByRole("status").getByText("Done.").waitFor();
check((await count("select count(*) from record_sources")) === 4, "applying makes the records");
check((await count("select count(*) from trace_links where status='ACTIVE' and \"linkType\"='DERIVED_FROM'")) === 2, "and links them");

await page.reload();
await sync();
await page.getByText("4 already up to date.").waitFor();
check(true, "syncing again changes nothing");

// Change a row and point it somewhere else.
await page.reload();
await editor.waitFor();
const cell = editor.getByText("UN-B, UN-Z9");
await cell.click({ clickCount: 3 });
await page.keyboard.type("UN-A");
await editor.getByText("Survives 500 wipe cycles").click({ clickCount: 3 });
await page.keyboard.type("Survives 1000 wipe cycles");
await page.getByText("All changes saved").waitFor();
await sync();
await page.getByText("Updated records (1)").waitFor();
check(await page.getByText("Links removed (1)").isVisible(), "preview shows the dropped link");
await page.getByRole("button", { name: /^Apply/ }).click();
await page.getByRole("status").getByText("Done.").waitFor();
check((await count("select count(*) from design_input_versions where \"versionNumber\"=2")) === 1, "the change is a new version");
check((await count("select count(*) from trace_links where status='ACTIVE' and \"linkType\"='DERIVED_FROM'")) === 2, "the link moved");

// Map
await page.goto(`${BASE}/matrix`);
await page.locator(".react-flow__node").first().waitFor();
check((await page.locator(".react-flow__node").count()) >= 5, "map shows records and their document");
check(await page.getByText("No design output satisfies it").first().isVisible(), "gaps are written on the map");
await page.waitForTimeout(600);
await shot("t2-map");
const node = (title) => page.locator(".react-flow__node", { hasText: title });
await node("rotate the device with one hand").locator("div.rounded-full").first().click();
const panel = page.getByRole("complementary", { name: "Details" });
await panel.waitFor();
check((await panel.innerText()).includes("Surgeon interview"), "clicking a dot shows its details");
await shot("t3-selected");
await panel.getByRole("button", { name: "Close details" }).click();

// Drag one dot's handle onto another.
const links = () => count("select count(*) from trace_links where status='ACTIVE'");
const before = await links();
const from = node("Survives 1000 wipe cycles");
await from.hover();
const handle = await from.locator(".react-flow__handle.source").boundingBox();
const to = await node("clean it between cases").locator(".react-flow__handle.target").boundingBox();
await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
await page.mouse.down();
await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
await page.mouse.up();
await page.getByText("Link them as:").waitFor();
await page.getByRole("button", { name: /is derived from/ }).click();
await page.waitForTimeout(1200);
check((await links()) === before + 1, "dragging between dots links them");

// Records: table, board, map
await page.goto(`${BASE}/items/user-needs`);
check(await page.getByRole("navigation", { name: "Record type" }).isVisible(), "record types are tabs");
check((await page.locator("tbody tr", { hasText: "with one hand" }).innerText()).includes("DI-"), "the table shows what each record links to");
await shot("t4-table");
await page.goto(`${BASE}/items/user-needs?view=board`);
const card = page.locator("li", { hasText: "with one hand" });
await card.dragTo(page.getByRole("region", { name: "In review" }));
await page.getByRole("region", { name: "In review" }).getByText("one hand").waitFor();
check(true, "dragging a card changes its status");
await page.locator("li", { hasText: "with one hand" }).dragTo(page.getByRole("region", { name: "Approved" }));
await page.getByRole("alert").getByText(/needs a signature/).waitFor();
check(true, "approval can't be dragged, and says why");
await shot("t5-board");
await page.goto(`${BASE}/items/user-needs?view=map`);
await page.locator(".react-flow__node").first().waitFor();
check(true, "records have their own map");

check(errors.length === 0, "no script errors", errors.slice(0, 3).join(" | "));
console.log(`${failed} failed`);
await browser.close();
await sql.end();
process.exit(failed ? 1 : 0);
