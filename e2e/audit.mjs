// Visits every screen as each role, at phone, tablet and desktop widths, light
// and dark, and reports overflow, unnamed controls, console errors, raw codes
// and low-contrast text. Run after flow.mjs and records.mjs.
import { chromium } from "playwright";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ quiet: true });
if (new URL(process.env.DATABASE_URL).hostname !== "localhost") throw new Error("Local databases only.");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const sql = new pg.Client({ connectionString: process.env.DATABASE_URL });
await sql.connect();
const rows = async (q) => (await sql.query(q)).rows;

const SLUG = {
  RISK_ITEM: "risks", USER_NEED: "user-needs", DESIGN_INPUT: "design-inputs", DESIGN_OUTPUT: "design-outputs",
  RISK_CONTROL: "risk-controls", VERIFICATION_TEST: "verification", VALIDATION_TEST: "validation",
  SUPPLIER: "suppliers", SUPPLIER_AUDIT: "supplier-audits", CAPA: "capas", NONCONFORMANCE: "nonconformances",
  COMPLAINT: "complaints", INTERNAL_AUDIT: "internal-audits", MANAGEMENT_REVIEW: "management-reviews",
  TRAINING_RECORD: "training-records", EQUIPMENT: "equipment",
};
const paths = [
  "/dashboard", "/documents", "/design-file", "/design-file/index", "/templates", "/vendors", "/vendors?view=compare", "/matrix", "/matrix?view=table",
  "/matrix?view=map", "/timeline", "/timeline?scope=all", "/items/user-needs?view=board", "/items/design-inputs?view=map", "/matrix/gaps", "/exports", "/audit-log", "/admin/users", "/admin/products", "/change-password",
  "/security-questions", "/recover?u=alice",
];
for (const slug of Object.values(SLUG)) paths.push(`/items/${slug}`);
for (const r of await rows(`SELECT DISTINCT ON ("itemType") id, "itemType" t FROM trace_items WHERE status <> 'RETIRED' ORDER BY "itemType", "createdAt"`)) {
  const base = `/items/${SLUG[r.t]}/${r.id}`;
  paths.push(base, `${base}/edit`, `${base}/history`, `/items/${SLUG[r.t]}/new`);
  if (r.t === "SUPPLIER") paths.push(`/vendors/${r.id}`);
}
for (const d of await rows(`SELECT DISTINCT ON (status) id FROM documents ORDER BY status, "createdAt"`)) paths.push(`/documents/${d.id}`);
for (const t of ["pdf", "csv"]) for (const n of ["matrix", "dhf", "gaps", "risk-register"]) paths.push(`/api/exports/${n}/${t}`);

const browser = await chromium.launch();
const problems = new Map();
const note = (kind, path, detail = "") => {
  const key = `${kind}: ${path.replace(/[0-9a-f-]{36}/g, ":id")}`;
  if (!problems.has(key)) problems.set(key, detail);
};

function inspect() {
  const out = { overflow: document.documentElement.scrollWidth - window.innerWidth, unnamed: [], raw: [], faint: [] };
  // On a desktop screen no table should need sideways scrolling inside its panel.
  out.boxed = window.innerWidth < 1200 ? 0 : Math.max(0, ...[...document.querySelectorAll("table")].map(
    (t) => t.getBoundingClientRect().width - t.parentElement.clientWidth));
  const visible = (el) => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
  for (const el of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea")) {
    if (!visible(el)) continue;
    const named = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.title || el.labels?.length ||
      (["BUTTON", "A"].includes(el.tagName) && el.textContent.trim()) || el.placeholder;
    if (!named) out.unnamed.push(el.outerHTML.slice(0, 110));
  }
  const text = (document.querySelector("main") ?? document.body).innerText;
  out.raw = [...new Set(text.match(/\b(AUDITOR_READONLY|[A-Z]{2,}_[A-Z_]{2,}|undefined|NaN|Invalid Date)\b|\[object Object\]|<\/?p>/g) ?? [])];

  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => {
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = c;
    canvas.fillRect(0, 0, 1, 1);
    const d = canvas.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const lum = (rgb) =>
    rgb
      .map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
      .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const background = (el) => {
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    let base = document.documentElement.classList.contains("dark") ? [10, 10, 10] : [255, 255, 255];
    for (const [r, g, b, a] of layers.reverse()) base = [r, g, b].map((v, i) => v * a + base[i] * (1 - a));
    return base;
  };
  const seen = new Set();
  for (const el of document.querySelectorAll("body *")) {
    if (!visible(el) || el.closest("[disabled], [aria-hidden=true], option, .react-flow__attribution")) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1)) continue;
    const style = getComputedStyle(el);
    if (Number(style.opacity) < 1) continue;
    const bg = background(el);
    const [r, g, b, a] = rgba(style.color);
    const fg = [r, g, b].map((v, i) => v * a + bg[i] * (1 - a));
    const [hi, lo] = [lum(fg), lum(bg)].sort((x, y) => y - x);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.6 && Number(style.fontWeight) >= 700);
    const key = String(el.className);
    if (ratio < (large ? 3 : 4.5) && !seen.has(key)) {
      seen.add(key);
      out.faint.push(`${ratio.toFixed(1)} "${el.textContent.trim().slice(0, 30)}" .${key.slice(0, 80)}`);
    }
  }
  out.faint = out.faint.slice(0, 6);
  return out;
}

async function visit(username, width, dark) {
  const context = await browser.newContext({ viewport: { width, height: 860 }, colorScheme: dark ? "dark" : "light" });
  const page = await context.newPage();
  let current = "/login";
  page.on("response", (r) => r.status() >= 500 && note(`server ${r.status()}`, current, r.url()));
  page.on("pageerror", (e) => note("page error", current, e.message.slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && !/status of 40[34]/.test(m.text()) && note("console error", current, m.text().slice(0, 200)));
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", "E2e-Password-123!");
  await page.click("button[type=submit]");
  await page.waitForURL(/dashboard/);
  for (const path of paths) {
    current = path;
    if (path.startsWith("/api/")) {
      const r = await page.request.get(`${BASE}${path}`);
      const body = await r.body();
      if (!r.ok() || body.length < 20) note("export failed", path, `${r.status()} ${body.length} bytes`);
      continue;
    }
    await page.goto(`${BASE}${path}`);
    await page.waitForLoadState("networkidle").catch(() => note("never settles", path));
    await page.waitForTimeout(150);
    const found = await page.evaluate(inspect);
    const where = `${path} @${width}${dark ? " dark" : ""}`;
    if (found.overflow > 1) note("sideways scroll", where, `${found.overflow}px`);
    if (found.boxed > 1) note("table wider than its panel", where, `${Math.round(found.boxed)}px`);
    if (found.unnamed.length) note("control without a name", path, found.unnamed.slice(0, 3).join(" "));
    if (found.raw.length && path !== "/audit-log") note("raw code on screen", path, found.raw.join(", "));
    if (found.faint.length) note(`low contrast${dark ? " (dark)" : ""}`, path, found.faint.join(" | "));
  }
  await context.close();
}

for (const [user, width, dark] of [
  ["e2e.qa", 1280, false], ["e2e.qa", 390, false], ["e2e.qa", 768, true], ["alice", 1280, true], ["audit", 390, true],
]) {
  console.log(`visiting ${paths.length} pages as ${user} at ${width}px${dark ? ", dark" : ""}`);
  await visit(user, width, dark);
}
console.log(`\n${problems.size} problems`);
for (const [key, detail] of problems) console.log(`- ${key} :: ${detail}`);
await browser.close();
await sql.end();
process.exit(problems.size ? 1 : 0);
