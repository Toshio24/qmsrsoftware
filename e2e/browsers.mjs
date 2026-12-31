// Two people suggesting in the same paragraph at once, in each browser engine,
// plus a phone-sized look at the new screens. Run after flow.mjs (it uses its users).
import { chromium, webkit } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
const END = process.platform === "darwin" ? "Meta+ArrowRight" : "End";
const START = process.platform === "darwin" ? "Meta+ArrowLeft" : "Home";
let failed = false;

for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const browser = await engine.launch();
  const errors = [];
  const check = (condition, label) => {
    console.log(`  ${condition ? "ok  " : "FAIL"} ${name}: ${label}`);
    if (!condition) failed = true;
  };
  try {
    const signIn = async (username) => {
      const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
      page.setDefaultTimeout(20_000);
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${BASE}/login`);
      await page.fill("#username", username);
      await page.fill("#password", "E2e-Password-123!");
      await page.click("button[type=submit]");
      await page.waitForURL(/dashboard/);
      return page;
    };
    const alice = await signIn("alice");
    const bob = await signIn("bob");
    const text = (page) => page.locator('[aria-label="Document text"]');
    const saved = (page) => page.getByText("All changes saved").waitFor();
    const plain = async (page) =>
      (await text(page).locator("p").first().evaluate((p) => {
        const copy = p.cloneNode(true);
        copy.querySelectorAll(".collaboration-carets__caret, .ProseMirror-widget").forEach((n) => n.remove());
        return copy.textContent;
      })).replace(/[\u200b\u2060]/g, "").replace(/\u00a0/g, " ");

    await alice.goto(`${BASE}/design-file`);
    await alice.getByPlaceholder("Document title").fill(`Browser check ${name}`);
    await alice.getByRole("button", { name: "Create blank document" }).click();
    await alice.waitForURL(/\/documents\/[0-9a-f-]{36}$/);
    const url = alice.url();
    await saved(alice);
    await text(alice).locator("p").first().click();
    await alice.keyboard.type("The pump delivers fluid.");
    await saved(alice);
    await bob.goto(url);
    await text(bob).getByText("The pump delivers fluid.").waitFor();

    for (const page of [alice, bob]) await page.getByLabel("Mode", { exact: true }).selectOption("suggesting");
    await text(alice).locator("p").first().click();
    await alice.keyboard.press(START);
    await text(bob).locator("p").first().click();
    await bob.keyboard.press(END);
    // Both type at the same time.
    await Promise.all([
      alice.keyboard.type("Model A. ", { delay: 40 }),
      bob.keyboard.type(" It is sterile.", { delay: 40 }),
    ]);
    for (let i = 0; i < 4; i++) await bob.keyboard.press("Backspace");
    await saved(alice);
    await saved(bob);
    const expected = "Model A. The pump delivers fluid. It is ster";
    for (const page of [alice, bob]) await text(page).getByText("Model A.").waitFor();
    await alice.waitForTimeout(800);
    check((await plain(alice)) === expected && (await plain(bob)) === expected, "both people see the same suggestions");
    const panel = alice.getByRole("region", { name: "Suggestions" });
    check(
      (await panel.getByText("Alice Author").count()) === 1 && (await panel.getByText("Bob Reviewer").count()) === 1,
      "each suggestion is credited to the right person"
    );

    // Accept one person's, reject the other's.
    await panel.locator("article", { hasText: "Alice Author" }).getByRole("button", { name: "Accept" }).click();
    await panel.locator("article", { hasText: "Bob Reviewer" }).getByRole("button", { name: "Reject" }).click();
    await panel.waitFor({ state: "detached" });
    await saved(alice);
    await bob.waitForTimeout(800);
    check(
      (await plain(alice)) === "Model A. The pump delivers fluid." && (await plain(bob)) === (await plain(alice)),
      "accepting one and rejecting the other gives the expected text for both"
    );

    // Forward delete strikes consecutive letters, and reload keeps it.
    await text(bob).locator("p").first().click();
    await bob.keyboard.press(START);
    for (let i = 0; i < 9; i++) await bob.keyboard.press("Delete");
    await saved(bob);
    await alice.reload();
    await text(alice).locator("del").first().waitFor();
    const struck = (await text(alice).locator("del").allInnerTexts()).join("").replace(/\u00a0/g, " ");
    check(struck === "Model A. ", `forward delete moves along (struck ${JSON.stringify(struck)}, text ${JSON.stringify(await plain(alice))})`);

    // And Backspace, from the far end, with no pauses between keys.
    await bob.keyboard.press(END);
    for (let i = 0; i < 6; i++) await bob.keyboard.press("Backspace");
    await saved(bob);
    await alice.waitForTimeout(1000);
    const both = (
      await text(alice).locator("del").evaluateAll((nodes) =>
        nodes.map((n) => {
          const copy = n.cloneNode(true);
          copy.querySelectorAll(".collaboration-carets__caret").forEach((c) => c.remove());
          return copy.textContent.replace(/\u2060/g, "");
        })
      )
    ).join("|").replace(/\u00a0/g, " ");
    check(both === "Model A. |fluid.", `backspace moves along (struck ${JSON.stringify(both)})`);

    await alice.setViewportSize({ width: 390, height: 844 });
    await alice.waitForTimeout(400);
    const overflow = await alice.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 1, "editor fits a phone");
    if (SHOTS) await alice.screenshot({ path: `${SHOTS}/phone-editor-${name}.png` });
    if (SHOTS && name === "chromium") {
      const found = await (async () => {
        await alice.goto(`${BASE}/documents`);
        const link = alice.getByRole("link", { name: /Design and Development Plan/ }).first();
        if (!(await link.count())) return false;
        await link.click();
        await alice.getByTestId("compare").waitFor();
        return true;
      })();
      if (found) {
        const wide = await alice.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        check(wide <= 1, "comparison fits a phone");
        await alice.getByTestId("compare").screenshot({ path: `${SHOTS}/phone-compare.png` });
        await alice.setViewportSize({ width: 1440, height: 900 });
        await alice.screenshot({ path: `${SHOTS}/compare-after.png` });
      }
    }
    check(errors.length === 0, `no page errors ${[...new Set(errors)].join(" | ").slice(0, 300)}`);
  } catch (error) {
    failed = true;
    console.log(`  FAIL ${name}: ${error.message.split("\n").slice(0, 4).join(" ")}`);
  }
  await browser.close();
}
process.exit(failed ? 1 : 0);
