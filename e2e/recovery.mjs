// Lockout, security questions, and what an administrator can do about both.
// Run after flow.mjs (it uses its users).
import { chromium } from "playwright";
import pg from "pg";
import dotenv from "dotenv";

dotenv.config({ quiet: true });
if (new URL(process.env.DATABASE_URL).hostname !== "localhost") throw new Error("Local databases only.");
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = "E2e-Password-123!";
const NEW_PASSWORD = "Recovered-Password-9!";
const sql = new pg.Client({ connectionString: process.env.DATABASE_URL });
await sql.connect();
const one = async (q, a) => (await sql.query(q, a)).rows[0];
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
async function tryPassword(page, username, password) {
  await page.goto(`${BASE}/login`);
  await page.waitForLoadState("networkidle");
  await page.fill("#username", username);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
  await wait(900);
}
async function signIn(username, password = PASSWORD) {
  const page = await fresh();
  await page.goto(`${BASE}/login`);
  await page.fill("#username", username);
  await page.fill("#password", password);
  await page.click("button[type=submit]");
  await page.waitForURL(/dashboard|change-password|security-questions/);
  return page;
}
const account = (name) => one(`SELECT * FROM users WHERE username=$1`, [name]);
const lock = (name) =>
  sql.query(
    `UPDATE users SET "failedLoginCount"=5, "lockedUntil"=(now() at time zone 'utc') + interval '15 minutes' WHERE username=$1`,
    [name]
  );
const reset = () =>
  sql.query(
    `UPDATE users SET "failedLoginCount"=0, "lockedUntil"=NULL, "recoveryAttempts"=0,
       "passwordHash"=(SELECT "passwordHash" FROM users WHERE username='alice') WHERE username='bob'`
  );
async function answer(page, a1, a2, password = NEW_PASSWORD, confirm = password) {
  await page.fill('input[name="answer1"]', a1);
  await page.fill('input[name="answer2"]', a2);
  await page.fill('input[name="newPassword"]', password);
  await page.fill('input[name="confirmNewPassword"]', confirm);
  await page.getByRole("button", { name: "Unlock and sign in" }).click();
  await wait(1200);
}
const unlockLink = (p) => p.getByRole("link", { name: "Unlock with your security questions" });
const alertText = async (p) => (await p.locator("[role=alert]").allInnerTexts()).join(" ");

console.log("\nSetting up an account");
const admin = await signIn("e2e.qa");
const name = `fresh${Date.now().toString().slice(-6)}`;
await attempt("first sign-in", async () => {
  await admin.goto(`${BASE}/admin/users`);
  await admin.fill('input[name="username"]', name);
  await admin.fill('input[name="fullName"]', "Fresh Person");
  await admin.fill('input[name="email"]', `${name}@example.test`);
  await admin.selectOption('form:has(input[name="temporaryPassword"]) select[name="role"]', "AUTHOR");
  await admin.fill('input[name="temporaryPassword"]', "Temp-Password-1!");
  await admin.getByRole("button", { name: /Create/ }).click();
  await admin.getByRole("cell", { name, exact: true }).waitFor();

  const page = await signIn(name, "Temp-Password-1!");
  await page.fill('input[name="currentPassword"]', "Temp-Password-1!");
  await page.fill('input[name="newPassword"]', PASSWORD);
  await page.fill('input[name="confirmNewPassword"]', PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await page.waitForURL(/security-questions/);
  check(true, "after the temporary password comes choosing security questions");
  await page.goto(`${BASE}/documents`);
  check(/security-questions/.test(page.url()), "they can't be skipped by typing an address", page.url());
  const csv = await page.request.get(`${BASE}/api/exports/matrix/csv`, { maxRedirects: 0 });
  check(csv.status() !== 200, "no exports until setup is finished", `${csv.status()}`);

  const save = async (q1, a1, q2, a2, password = PASSWORD) => {
    await page.selectOption('select[name="question1"]', q1);
    await page.fill('input[name="answer1"]', a1);
    await page.selectOption('select[name="question2"]', q2);
    await page.fill('input[name="answer2"]', a2);
    await page.fill('input[name="password"]', password);
    await page.getByRole("button", { name: "Save security questions" }).click();
    await wait(900);
  };
  await save("first_pet", "Biscuit", "first_pet", "Waffles");
  check(/two different questions/.test(await alertText(page)), "the same question can't be chosen twice");
  await save("first_pet", "Biscuit", "first_school", "biscuit");
  check(/different answer/.test(await alertText(page)), "one answer can't serve both");
  await save("first_pet", "  a ", "first_school", "Hillside");
  check(/3 to 100/.test(await alertText(page)), "a one-letter answer is refused");
  await save("first_pet", "Biscuit", "first_school", "Hillside", "not-my-password");
  check(/password is incorrect/.test(await alertText(page)), "saving needs the password");
  await save("first_pet", "Mr  Biscuit", "first_school", "Hillside Primary");
  await page.waitForURL(/dashboard/);
  check(true, "with two good answers the account is ready");
  const row = await account(name);
  check(/^\$argon2/.test(row.securityAnswer1Hash) && !JSON.stringify(row).includes("Biscuit"), "answers are stored only as hashes");
});

console.log("\nGetting locked out and back in");
await attempt("recover", async () => {
  const other = await signIn(name);
  const page = await fresh();
  for (let i = 0; i < 4; i++) await tryPassword(page, name, `wrong-${i}-password`);
  check((await unlockLink(page).count()) === 0, "no unlock offer before the account is locked");
  await tryPassword(page, name, "wrong-fifth-password");
  check(/locked/i.test(await alertText(page)) && (await unlockLink(page).count()) === 1, "the fifth wrong password locks it and offers the questions", await alertText(page));
  await tryPassword(page, name, PASSWORD);
  check(!/dashboard/.test(page.url()) && (await unlockLink(page).count()) === 1, "even the right password waits while locked");
  await unlockLink(page).click();
  await page.getByText("What was the name of your first pet?").waitFor();
  check(true, "their own two questions are asked");

  await answer(page, "Mr Biscuit", "Hillside Primary", "Some-Password-1!", "Other-Password-1!");
  check((await account(name)).recoveryAttempts === 0, "a mistyped new password doesn't use up a try");
  await answer(page, "Mr Biscuit", "wrong school");
  check(/2 tries left/.test(await alertText(page)), "a wrong answer says how many tries are left", await alertText(page));
  await answer(page, "  MR   BISCUIT ", "hillside primary");
  await page.waitForURL(/dashboard/);
  check(true, "right answers, whatever the capitals and spacing, sign them in");
  const row = await account(name);
  check(!row.lockedUntil && row.recoveryAttempts === 0 && row.recoveredAt, "the lock and the counters are cleared");
  await other.goto(`${BASE}/dashboard`);
  check(/login/.test(other.url()), "every earlier session is ended", other.url());
  const old = await fresh();
  await tryPassword(old, name, PASSWORD);
  check(!/dashboard/.test(old.url()), "the old password no longer works");
  await signIn(name, NEW_PASSWORD);
  check(true, "the new one does");
  const logged = await one(`SELECT count(*) n FROM audit_log WHERE "entityId"=$1 AND "reasonForChange" LIKE '%security questions%' AND action='PASSWORD_CHANGE'`, [row.id]);
  check(Number(logged.n) === 1, "the recovery is in the audit log");
});

console.log("\nGuessing the answers");
await attempt("guessing", async () => {
  await reset();
  await lock("bob");
  const tabs = await Promise.all(Array.from({ length: 10 }, () => fresh()));
  for (const [i, t] of tabs.entries()) {
    await t.goto(`${BASE}/recover?u=bob`);
    await t.waitForLoadState("networkidle");
    await t.fill('input[name="answer1"]', `guess ${i}`);
    await t.fill('input[name="answer2"]', `guess ${i}b`);
    await t.fill('input[name="newPassword"]', NEW_PASSWORD);
    await t.fill('input[name="confirmNewPassword"]', NEW_PASSWORD);
  }
  const counted = async () => Number((await one(`SELECT count(*) n FROM audit_log WHERE "reasonForChange" LIKE 'Wrong security answers%'`)).n);
  const before = await counted();
  await Promise.all(tabs.map((t) => t.getByRole("button", { name: "Unlock and sign in" }).click()));
  await wait(5000);
  const tried = (await counted()) - before;
  check(tried === 3, "ten guesses at once get exactly three tries", `${tried}`);
  const after = await fresh();
  await after.goto(`${BASE}/recover?u=bob`);
  check((await after.locator('input[name="answer1"]').count()) === 0, "then the questions are closed, even to the right answers");
  await sql.query(`UPDATE users SET "lockedUntil"=(now() at time zone 'utc') - interval '1 minute' WHERE username='bob'`);
  await lock("bob");
  await after.reload();
  check((await after.locator('input[name="answer1"]').count()) === 0, "and a later lock doesn't reopen them");
  await Promise.all(tabs.map((t) => t.context().close()));
});

console.log("\nWho is offered the questions");
await attempt("eligibility", async () => {
  await reset();
  const page = await fresh();
  const offered = async (u) => {
    await page.goto(`${BASE}/recover?u=${u}`);
    return (await page.locator('input[name="answer1"]').count()) === 1;
  };
  check(!(await offered("bob")), "not for an account that isn't locked");
  check(!(await offered("nobody-here")), "not for a name that doesn't exist");
  check(!(await offered("bob&u=alice")), "not for a doubled address");
  check(!(await offered("")), "not for an empty name");
  await lock("bob");
  check(await offered("BOB"), "capitals in the username don't matter");
  // A form left open must not work once things have changed.
  await sql.query(`UPDATE users SET "isActive"=false WHERE username='bob'`);
  await answer(page, "rex the dog", "springfield");
  check(!/dashboard/.test(page.url()) && (await account("bob")).isActive === false, "a form opened before deactivation can't be used");
  await sql.query(`UPDATE users SET "isActive"=true WHERE username='bob'`);
  await lock("bob");
  await offered("bob");
  await sql.query(`UPDATE users SET "lockedUntil"=NULL, "failedLoginCount"=0 WHERE username='bob'`);
  await answer(page, "rex the dog", "springfield");
  check(!/dashboard/.test(page.url()), "nor one opened before an administrator unlocked the account");
});

console.log("\nThe administrator");
const bobRow = () => admin.locator("tr", { hasText: "Bob Reviewer" });
await attempt("unlock", async () => {
  await reset();
  await lock("bob");
  await sql.query(`UPDATE users SET "recoveryAttempts"=3 WHERE username='bob'`);
  await admin.goto(`${BASE}/admin/users`);
  await bobRow().getByText(/Locked until .* UTC/).waitFor();
  check((await bobRow().getByText("Security answers failed too often").count()) === 1, "sees who is locked and why");
  await bobRow().getByRole("button", { name: "Unlock" }).click();
  await bobRow().getByText(/Locked until/).waitFor({ state: "detached" });
  const row = await account("bob");
  check(!row.lockedUntil && row.failedLoginCount === 0 && row.recoveryAttempts === 0, "Unlock clears the lock and the question tries");
  await signIn("bob");
  check(true, "and they sign in with their usual password");
});
await attempt("temporary password", async () => {
  await reset();
  await lock("bob");
  await admin.goto(`${BASE}/admin/users`);
  await bobRow().getByText("Reset password", { exact: true }).click();
  await bobRow().getByLabel("Temporary password for bob").fill("Granted-By-Admin-1!");
  await bobRow().getByRole("button", { name: "Set password" }).click();
  await bobRow().getByText("Done.").waitFor();
  const page = await signIn("bob", "Granted-By-Admin-1!");
  check(/change-password/.test(page.url()), "a locked-out person can be given a temporary password", page.url());
});
await attempt("reset questions", async () => {
  await reset();
  await sql.query(`UPDATE users SET "forcePasswordReset"=false WHERE username='bob'`);
  const bob = await signIn("bob");
  await admin.goto(`${BASE}/admin/users`);
  await bobRow().getByRole("button", { name: "Reset questions" }).click();
  await bobRow().getByText("No security questions yet").waitFor();
  await bob.goto(`${BASE}/dashboard`);
  check(/security-questions/.test(bob.url()), "after a questions reset they choose new ones", bob.url());
  await lock("bob");
  const page = await fresh();
  await page.goto(`${BASE}/recover?u=bob`);
  check((await page.locator('input[name="answer1"]').count()) === 0, "with none on file, only an administrator can help");
  await reset();
});
await attempt("not for others", async () => {
  const alice = await signIn("alice");
  await alice.goto(`${BASE}/admin/users`);
  check(!/admin/.test(alice.url()), "only administrators reach these controls");
});

console.log("\nOn a phone");
await attempt("phone", async () => {
  await lock("bob");
  await sql.query(
    `UPDATE users SET "securityQuestion1"='childhood_friend', "securityAnswer1Hash"=(SELECT "securityAnswer1Hash" FROM users WHERE username='alice'),
       "securityQuestion2"='grandmother', "securityAnswer2Hash"=(SELECT "securityAnswer2Hash" FROM users WHERE username='alice') WHERE username='bob'`
  );
  const page = await fresh(360);
  await page.goto(`${BASE}/recover?u=bob`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(wide <= 0, "the unlock page fits a narrow screen", `${wide}px over`);
  await reset();
});

console.log(`\n${failures} failed checks`);
if (serverErrors.length) console.log("Server or page errors:\n" + [...new Set(serverErrors)].join("\n"));
await browser.close();
await sql.end();
process.exit(failures || serverErrors.length ? 1 : 0);
