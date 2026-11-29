const fs = require("fs"),
  path = require("path"),
  assert = require("assert").strict;
const { launchBrowser, newTestPage } = require("./browser.cjs");
const root = path.resolve(__dirname, ".."),
  shots = path.join(root, "quick-start-screenshots");
fs.mkdirSync(shots, { recursive: true });
(async () => {
  const browser = await launchBrowser(),
    checks = [],
    errors = [];
  async function check(name, fn) {
    try {
      const detail = await fn();
      checks.push({ name, ok: true, detail });
      console.log("PASS", name);
    } catch (error) {
      checks.push({ name, ok: false, error: error.stack });
      console.error("FAIL", name, error.message);
    }
  }
  try {
    const p = await newTestPage(browser, {
      viewport: { width: 390, height: 844 },
    });
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    await p.goto("file://" + path.join(root, "index.html"));
    const canvas = p.frameLocator("#ss-canvas-frame");
    await check(
      "A phone starts from a visible Create in a minute action",
      async () => {
        const button = canvas.getByRole("button", {
          name: "Create in a minute →",
        });
        assert(await button.isVisible());
        await p.screenshot({ path: path.join(shots, "01-start-mobile.png") });
        await button.click();
        assert(
          await p
            .getByRole("dialog", { name: "What would you like to make?" })
            .isVisible(),
        );
        return true;
      },
    );
    await check(
      "The starter sheet fits 320–430px viewports and uses large touch targets",
      async () => {
        const result = [];
        for (const width of [320, 360, 390, 430]) {
          await p.setViewportSize({ width, height: 844 });
          const r = await p.evaluate(() => ({
            width: innerWidth,
            scroll: document.documentElement.scrollWidth,
            buttons: [
              ...document.querySelectorAll("#ss-quick-start button"),
            ].map((b) => b.getBoundingClientRect().height),
            card: document
              .querySelector(".ss-start-card")
              .getBoundingClientRect()
              .toJSON(),
          }));
          assert(r.scroll <= width);
          assert(r.buttons.every((h) => h >= 44));
          assert(r.card.top >= 0 && r.card.bottom <= 844);
          result.push(r.width);
        }
        await p.setViewportSize({ width: 390, height: 844 });
        await p.screenshot({ path: path.join(shots, "02-choose-mobile.png") });
        return result;
      },
    );
    await check(
      "Two taps create a named, editable page without an account",
      async () => {
        await p.locator("[data-starter=interactive]").click();
        await p.locator("#ss-start-name").fill("My first mobile site");
        await p.getByRole("button", { name: "Create my page →" }).click();
        const r = await p.evaluate(() => ({
          title: state.page.title,
          sections: state.page.sections.length,
          guide: !document.getElementById("ss-start-guide").hidden,
          saved: !!localStorage.getItem("ss-page"),
          selectedTitle:
            document.getElementById("proj-tab-select").selectedOptions[0]
              .textContent,
        }));
        assert.equal(r.title, "My first mobile site");
        assert.equal(r.sections, 2);
        assert(r.guide && r.saved);
        assert(r.selectedTitle.includes(r.title));
        const colors = await canvas
          .locator(".starter-action")
          .evaluate((b) => ({
            background: getComputedStyle(b).backgroundColor,
            color: getComputedStyle(b).color,
          }));
        assert.equal(colors.background, "rgb(79, 70, 229)");
        assert.equal(colors.color, "rgb(255, 255, 255)");
        await p.screenshot({
          path: path.join(shots, "03-first-page-mobile.png"),
        });
        return r;
      },
    );
    await check("The mobile title gets its own full-width row", async () => {
      const r = await p.evaluate(() => {
        const title = document
            .querySelector("#page-title")
            .getBoundingClientRect(),
          project = document
            .querySelector("#proj-tab-mobile")
            .getBoundingClientRect(),
          tools = document.querySelector(".hd-tools").getBoundingClientRect();
        return {
          title: title.toJSON(),
          project: project.toJSON(),
          tools: tools.toJSON(),
          width: innerWidth,
        };
      });
      assert(r.title.top >= r.project.bottom);
      assert(r.tools.top >= r.title.bottom);
      assert(r.title.width > r.width * 0.8);
      return r;
    });
    await check("Edit headline focuses actual canvas text", async () => {
      await p.locator("[data-start-action=edit]").click();
      await p.keyboard.insertText("Built on my phone");
      const text = await canvas.locator("#block-0-0 h1").innerText();
      assert.equal(text, "Built on my phone");
      return text;
    });
    await check("Try the page runs its real SafeScript button", async () => {
      await p.locator("#ss-start-guide summary").click();
      await p.locator("[data-start-action=test]").click();
      assert(
        await p.evaluate(() =>
          localStorage.getItem("ss-page").includes("Built on my phone"),
        ),
      );
      await canvas.locator(".starter-action").click();
      await p.waitForFunction(() =>
        StudioCanvas.root.textContent.includes("Hello! Your page is working"),
      );
      await p.screenshot({ path: path.join(shots, "04-test-mobile.png") });
      return await canvas.locator(".starter-action").innerText();
    });
    await check(
      "A mobile project download includes the edited content and handlers",
      async () => {
        await p.locator("#ss-start-guide summary").click();
        const pending = p.waitForEvent("download");
        await p.locator("[data-start-action=save]").click();
        const download = await pending,
          file = path.join(root, "artifacts/mobile-starter.safestudio");
        await download.saveAs(file);
        const data = JSON.parse(fs.readFileSync(file));
        assert(
          data.pages.some((page) =>
            page.sections[0].blocks[0].content.includes("Built on my phone"),
          ),
        );
        assert(
          Object.keys(
            data.pages.find((page) => page.title === "My first mobile site")
              .handlers,
          ).length,
        );
        return {
          filename: download.suggestedFilename(),
          pages: data.pages.length,
        };
      },
    );
    await check(
      "Creating another starter preserves the existing page",
      async () => {
        await p.evaluate(() => {
          SS.setMode("editing");
          SS.openQuickStart();
        });
        await p.locator("[data-starter=business]").click();
        await p.getByRole("button", { name: "Create my page →" }).click();
        const r = await p.evaluate(() => ({
          title: state.page.title,
          pages: state.project.pages.map((p) => p.title),
        }));
        assert(r.pages.includes("My first mobile site"));
        assert.equal(r.title, "My business");
        await p.setViewportSize({ width: 1440, height: 1000 });
        await p.evaluate(() => SS.openQuickStart());
        await p.screenshot({ path: path.join(shots, "05-choose-desktop.png") });
        await p
          .getByRole("button", { name: "Close quick start", exact: true })
          .click();
        await p.screenshot({
          path: path.join(shots, "06-first-page-desktop.png"),
        });
        return r;
      },
    );
  } finally {
    await browser.close();
  }
  const report = {
    checks,
    passed: checks.filter((c) => c.ok).length,
    failed: checks.filter((c) => !c.ok).length,
    pageErrors: errors,
  };
  fs.writeFileSync(
    path.join(root, "artifacts/QUICK-START-RESULTS.json"),
    JSON.stringify(report, null, 2),
  );
  if (report.failed || errors.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
