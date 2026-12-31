// Follows every link and presses every button on every screen, as an
// administrator, an author and an auditor, and reports anything that errors,
// does nothing, or is offered to someone who isn't allowed to use it.
// Changes data, so run it last, against a throwaway database.
import { chromium } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
if (!BASE.startsWith("http://localhost")) throw new Error("Local servers only.");
const PASSWORD = "E2e-Password-123!";
// Pages of one shape (records, documents) visited per role, and controls pressed per page.
const PER_SHAPE = 3;
const PER_PAGE = 60;

const problems = new Map();
const shape = (url) =>
  url.replace(BASE, "").split("#")[0].replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ":id").replace(/=[^&]+/g, "=*");
const note = (role, kind, url, detail = "") => {
  const key = `[${role}] ${kind} ${shape(url)} ${detail}`.slice(0, 260);
  if (!problems.has(key)) console.log(`found: ${key}`);
  problems.set(key, (problems.get(key) ?? 0) + 1);
};

const CONTROLS = "button:visible:not([disabled]), summary:visible, select:visible:not([disabled])";
// These would end the crawler's own session or lock out the accounts it uses.
const SKIP = /log out|deactivate|reset|change role|delete user|print/i;

const browser = await chromium.launch();

// ROLES=auditor runs one of them; the full run takes a long while.
const ROLES = [["admin", "e2e.qa"], ["author", "alice"], ["auditor", "audit"]];
for (const [role, username] of ROLES.filter(([r]) => !process.env.ROLES || process.env.ROLES.split(",").includes(r))) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  let current = "";
  let activity = 0;
  page.on("dialog", (d) => (activity++, d.accept().catch(() => {})));
  page.on("download", () => activity++);
  page.on("filechooser", () => activity++);
  page.on("popup", (p) => (activity++, p.close().catch(() => {})));
  page.on("request", () => activity++);
  page.on("pageerror", (e) => note(role, "script error", page.url(), `${current}: ${e.message.slice(0, 140)}`));
  page.on("console", (m) => {
    if (m.type() === "error") note(role, "console error", page.url(), `${current}: ${m.text().slice(0, 140)}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 500) note(role, `server ${r.status()}`, page.url(), `${current} ${shape(r.url())}`);
  });

  const signIn = async () => {
    await page.goto(`${BASE}/login`);
    await page.fill("#username", username);
    await page.fill("#password", PASSWORD);
    await page.click('button[type="submit"]');
    await page.waitForURL(/dashboard/);
  };
  const open = async (url) => {
    current = "load";
    const response = await page.goto(url, { waitUntil: "load" });
    if (/\/login/.test(page.url())) {
      await signIn();
      await page.goto(url, { waitUntil: "load" });
    }
    await page.waitForTimeout(350);
    return response;
  };
  const broken = async (url) => {
    const text = await page.locator("body").innerText().catch(() => "");
    if (/Something went wrong/.test(text)) note(role, "error screen", url, current);
    if (/That page doesn’t exist/.test(text)) note(role, "missing page", url, current);
    if (/Your role is read only|don.t have permission/i.test(text)) note(role, "offered what isn't allowed", url, current);
  };

  await signIn();
  const queue = [`${BASE}/dashboard`];
  const queued = new Set(queue);
  const perShape = new Map();
  let visited = 0;
  let pressed = 0;

  const collect = async () => {
    const hrefs = await page.$$eval("a[href]", (links) => links.map((a) => a.href)).catch(() => []);
    for (const href of hrefs) {
      const url = href.split("#")[0];
      if (!url.startsWith(`${BASE}/`) || url.includes("/api/") || queued.has(url)) continue;
      const count = perShape.get(shape(url)) ?? 0;
      if (count >= PER_SHAPE) continue;
      perShape.set(shape(url), count + 1);
      queued.add(url);
      queue.push(url);
    }
  };

  while (queue.length) {
    const url = queue.shift();
    const response = await open(url);
    visited++;
    if (response && response.status() >= 400) note(role, `link gives ${response.status()}`, url);
    // A link that bounces somewhere else was shown to someone who can't use it.
    const landed = new URL(page.url()).pathname;
    const asked = new URL(url).pathname;
    if (landed !== asked && asked !== "/") note(role, `link redirects to ${shape(landed)}`, url);
    await broken(url);
    await collect();

    const total = Math.min(await page.locator(CONTROLS).count(), PER_PAGE);
    const done = new Set();
    for (let i = 0; i < total; i++) {
      if (page.url() !== url) await open(url);
      const control = page.locator(CONTROLS).nth(i);
      const info = await control
        .evaluate((el) => ({
          tag: el.tagName,
          name: (el.getAttribute("aria-label") || el.textContent || el.title || "").trim().slice(0, 40),
          pressed: el.getAttribute("aria-pressed") === "true" || el.getAttribute("aria-selected") === "true",
          submits: el.tagName === "BUTTON" && !!el.form && el.type === "submit",
          // These only scroll or zoom, which leaves the page itself unchanged.
          scrolls: !!el.closest('[aria-label="Document outline"], .react-flow__controls'),
        }), null, { timeout: 2000 })
        .catch(() => null);
      if (!info || SKIP.test(info.name)) continue;
      // Rows repeat the same controls; one of each kind per page is enough.
      const kind = `${info.tag}:${info.name.replace(/\b[A-Z]+(-[A-Z0-9.]+)+\b/g, "#")}`;
      if (done.has(kind)) continue;
      done.add(kind);
      current = `${info.tag.toLowerCase()} "${info.name}"`;
      pressed++;

      const snapshot = () => page.evaluate(() => document.documentElement.outerHTML + location.href + [...document.querySelectorAll("input, textarea, a, button, [contenteditable]")].indexOf(document.activeElement === document.querySelector(":focus") && document.activeElement.tagName !== "BUTTON" ? document.activeElement : null)).catch(() => "");
      const before = await snapshot();
      const seen = activity;
      try {
        if (info.tag === "SELECT") {
          const values = await control.evaluate((s) => [...s.options].filter((o) => !o.disabled).map((o) => o.value));
          const now = await control.inputValue();
          const other = values.filter((v) => v !== now).at(-1);
          if (other === undefined) continue;
          await control.selectOption(other, { timeout: 2000 });
        } else {
          await control.click({ timeout: 2000 });
        }
      } catch (e) {
        note(role, "can't be clicked", url, `${current}: ${e.message.split("\n")[0].slice(0, 80)}`);
        continue;
      }
      await page.waitForTimeout(500);
      const after = await snapshot();
      // A form with a required box left empty is answered by the browser itself.
      const invalid = info.submits && (await page.locator("form :invalid").count()) > 0;
      if (before === after && seen === activity && !invalid && !info.pressed && !info.scrolls && info.tag !== "SELECT") {
        note(role, "does nothing", url, current);
      }
      await broken(page.url());
      await collect();
      // Menus and forms opened by a click change what the next index points at.
      if (after !== before) await open(url);
    }
  }
  console.log(`${role}: ${visited} pages, ${pressed} controls`);
  await context.close();
}
await browser.close();

for (const [key, count] of [...problems].sort()) console.log(`${count}×  ${key}`);
console.log(`${problems.size} problems`);
process.exit(problems.size ? 1 : 0);
