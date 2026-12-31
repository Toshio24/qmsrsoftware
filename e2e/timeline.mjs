// The timeline: add, move, stretch, link, baseline, delete and undo.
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
const event = async (title) =>
  (await sql.query(
    `select to_char("startDate",'YYYY-MM-DD') start, to_char("endDate",'YYYY-MM-DD') "end", "removedAt" from timeline_events where title=$1`,
    [title]
  )).rows[0];
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

let failed = 0;
const check = (condition, label, detail = "") => {
  if (!condition) failed++;
  console.log(`  ${condition ? "ok  " : "FAIL"} ${label}${condition ? "" : ` ${detail}`}`);
};

const browser = await chromium.launch();
const errors = [];
const signIn = async (username) => {
  const context = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", "E2e-Password-123!");
  await page.click('button[type="submit"]');
  await page.waitForURL(/dashboard/);
  return page;
};
const page = await signIn("alice");
const shot = async (name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
const panel = page.getByRole("complementary", { name: "Event" });
const idle = () => page.waitForTimeout(900);

await page.getByRole("link", { name: "Timeline" }).click();
await page.getByText("Nothing planned yet.").waitFor();
check(true, "Timeline has its own sidebar entry and an empty state");

const add = async (title, lane, start, end, milestone = false) => {
  await page.getByRole("button", { name: "Add event" }).click();
  await panel.getByLabel("Name").fill(title);
  if (milestone) await panel.getByLabel("Milestone").check();
  await panel.getByLabel("Lane").fill(lane);
  await panel.getByLabel(milestone ? "Date" : "Start", { exact: true }).fill(start);
  if (!milestone) await panel.getByLabel("End", { exact: true }).fill(end);
  await panel.getByRole("button", { name: "Add to timeline" }).click();
  await page.locator(`g[data-event="${title}"]`).waitFor();
  await panel.getByRole("button", { name: "Close" }).click();
};
await add("Design verification", "Design", "2027-02-01", "2027-03-15");
await add("Submit 510(k)", "Regulatory", "2027-03-20", "2027-03-20", true);
await add("Pilot build", "Manufacturing", "2027-04-01", "2027-05-31");

// Move and stretch by dragging. Months view is 6px a day.
await page.getByRole("button", { name: "Months" }).click();
await idle();
const drag = async (locator, dx) => {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 12 });
  await page.mouse.up();
  await idle();
};
await drag(page.locator('g[data-event="Pilot build"] [data-part="bar"]'), 60);
let pilot = await event("Pilot build");
check(pilot.start === "2027-04-11" && pilot.end === "2027-06-10", "dragging a bar moves it", JSON.stringify(pilot));
await drag(page.locator('g[data-event="Pilot build"] [data-part="end"]'), 30);
pilot = await event("Pilot build");
check(pilot.start === "2027-04-11" && pilot.end === "2027-06-15", "dragging an end stretches it", JSON.stringify(pilot));
await page.getByRole("button", { name: "Undo" }).click();
await idle();
check((await event("Pilot build")).end === "2027-06-10", "undo puts it back");

// Link: the pilot build waits for the submission, which waits for verification.
await page.locator('button[title="Submit 510(k)"]').click();
await panel.getByLabel("Add something this starts after").selectOption({ label: "Design verification" });
await idle();
await page.locator('button[title="Pilot build"]').click();
await panel.getByLabel("Add something this starts after").selectOption({ label: "Submit 510(k)" });
await idle();
check((await sql.query(`select count(*) from timeline_dependencies where "removedAt" is null`)).rows[0].count === "2", "events can be linked");
await page.locator('button[title="Design verification"]').click();
await panel.getByLabel("Add something this starts after").selectOption({ label: "Pilot build" });
await page.getByRole("alert").getByText("wait on itself").waitFor();
check(true, "a loop is refused");

await panel.getByRole("button", { name: "Close" }).click();
await page.getByRole("button", { name: "Save baseline" }).click();
await idle();
const before = { submit: await event("Submit 510(k)"), pilot: await event("Pilot build") };
await page.locator('button[title="Design verification"]').click();
await panel.getByLabel("End", { exact: true }).fill("2027-04-30");
await panel.getByRole("button", { name: "Save" }).click();
await page.getByRole("status").getByText("2 dependent events moved too").waitFor();
const submit = await event("Submit 510(k)");
pilot = await event("Pilot build");
check(submit.start === "2027-04-30", "a later end pushes the milestone", submit.start);
check(pilot.start === "2027-05-01" && days(pilot.start, pilot.end) === days(before.pilot.start, before.pilot.end), "and what follows it, keeping its length", JSON.stringify(pilot));
await page.locator('button[title="Pilot build"]').click();
await panel.getByText(/later than the baseline/).waitFor();
check(true, "slip against the baseline is shown");
await shot("g1-quarters");
await page.getByRole("button", { name: "Undo" }).click();
await idle();
check((await event("Submit 510(k)")).start === before.submit.start && (await event("Design verification")).end === "2027-03-15", "undo reverts the whole cascade");

// Drag from one bar's dot onto another row.
await panel.getByRole("button", { name: "Close" }).click();
await add("Clinical study", "Clinical", "2027-07-01", "2027-08-01");
const source = page.locator('g[data-event="Pilot build"]');
await source.locator('[data-part="bar"]').scrollIntoViewIfNeeded();
await source.locator('[data-part="bar"]').hover();
const dot = await source.locator('[data-part="link"]').boundingBox();
const target = await page.locator('g[data-event="Clinical study"] [data-part="bar"]').boundingBox();
await page.mouse.move(dot.x + 4, dot.y + 4);
await page.mouse.down();
await page.mouse.move(target.x + 10, target.y + 9, { steps: 12 });
await page.mouse.up();
await idle();
check((await sql.query(`select count(*) from timeline_dependencies where "removedAt" is null`)).rows[0].count === "3", "dragging the dot links two bars");

await page.locator('button[title="Clinical study"]').click();
await panel.getByRole("button", { name: "Delete" }).click();
await page.getByRole("status").getByText("stays in the history").waitFor();
check((await event("Clinical study")).removedAt !== null, "delete hides the event");
await page.getByRole("button", { name: "Undo" }).click();
await idle();
check((await event("Clinical study")).removedAt === null, "and undo brings it back");
await page.getByRole("button", { name: "Quarters" }).click();
await idle();
await shot("g2-chart");
await page.getByRole("link", { name: "All products" }).click();
await page.getByText("Test Device · Design").waitFor();
check(true, "the all-products chart groups by product");

const auditor = await signIn("audit");
await auditor.goto(`${BASE}/timeline`);
await auditor.locator('button[title="Pilot build"]').click();
check((await auditor.getByRole("button", { name: "Add event" }).count()) === 0, "an auditor can't add");
check(await auditor.getByLabel("Name").isDisabled(), "or edit");

check(errors.length === 0, "no script errors", errors.slice(0, 3).join(" | "));
console.log(`${failed} failed`);
await browser.close();
await sql.end();
process.exit(failed ? 1 : 0);
