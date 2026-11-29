const fs = require("fs"),
  path = require("path"),
  assert = require("assert").strict;
const { launchBrowser, newTestPage } = require("./browser.cjs");
const root = path.resolve(__dirname, ".."),
  shots = path.join(root, "section-layout-screenshots"),
  checks = [],
  pageErrors = [];
fs.mkdirSync(shots, { recursive: true });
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
function rects(container) {
  const cs = getComputedStyle(container),
    children = [...container.children].filter((e) =>
      e.matches(".ss-block,.block,.ss-tool-child"),
    );
  return {
    width: container.clientWidth,
    scroll: container.scrollWidth,
    display: cs.display,
    grid: cs.gridTemplateColumns,
    children: children.map((e) => ({
      width: e.getBoundingClientRect().width,
      top: e.getBoundingClientRect().top,
      left: e.getBoundingClientRect().left,
      display: getComputedStyle(e).display,
    })),
    documentWidth: container.ownerDocument.documentElement.scrollWidth,
    viewport: container.ownerDocument.defaultView.innerWidth,
  };
}
(async () => {
  const browser = await launchBrowser();
  try {
    const p = await newTestPage(browser, {
      viewport: { width: 1440, height: 1000 },
    });
    p.on("pageerror", (e) => pageErrors.push(e.message));
    p.on("dialog", (d) => d.accept());
    await p.goto("file://" + path.join(root, "index.html"));
    await p.evaluate(() => {
      state.page.sections = [
        {
          layoutKey: "text-2col",
          customId: "ResponsiveGrid",
          desktopColumns: "4fr 1fr",
          padding: "16px",
          gap: "0px",
          blocks: [
            {
              role: "text",
              tool: "Streams/html",
              content:
                "<h2>Main column</h2><p>The wider column takes eighty percent of the available space.</p>",
            },
            {
              role: "text",
              tool: "Streams/html",
              content:
                "<h2>Aside</h2><p>The smaller column stays beside it when requested.</p>",
            },
          ],
        },
      ];
      state.handlers = {};
      state.page.customTools = [];
      state.project = null;
      renderAll();
      save();
      SS.selectSection(0);
    });
    const canvas = p.frameLocator("#ss-canvas-frame");
    const measure = () =>
      canvas.locator("#sec-0 > .ss-sec-body").evaluate(rects);
    await check(
      "Desktop controls expose inherited widths and all seven mobile arrangements",
      async () => {
        assert.equal(
          await p.getByLabel("Desktop columns", { exact: true }).inputValue(),
          "4fr 1fr",
        );
        assert.equal(
          await p
            .getByLabel("Mobile arrangement", { exact: true })
            .locator("option")
            .count(),
          7,
        );
        const r = await measure();
        assert(Math.abs(r.children[0].width / r.children[1].width - 4) < 0.05);
        await p.screenshot({
          path: path.join(shots, "01-desktop-controls.png"),
        });
        return r;
      },
    );
    await check(
      "Desktop percentage input preserves 80/20 proportions with a gap",
      async () => {
        await p.getByLabel("Desktop columns", { exact: true }).fill("80% 20%");
        await p.getByLabel("Desktop columns", { exact: true }).press("Tab");
        await p.evaluate(() => SS.updateSecProp(0, "gap", "16px"));
        const r = await measure();
        assert(Math.abs(r.children[0].width / r.children[1].width - 4) < 0.05);
        assert(r.scroll <= r.width + 1);
        return r;
      },
    );
    await check(
      "Stack is full width on phones and desktop proportions survive returning to desktop",
      async () => {
        await p
          .getByLabel("Mobile arrangement", { exact: true })
          .selectOption("stack");
        await p
          .getByRole("button", { name: "Preview phone layout", exact: true })
          .click();
        let r = await measure();
        assert(r.children[1].top > r.children[0].top);
        assert(Math.abs(r.children[0].width - r.children[1].width) < 1);
        await p.evaluate(() => {
          state.page.sections[0].layoutKey = "features-icons-3";
          renderCanvas();
        });
        r = await measure();
        assert(r.children.every((c) => c.width >= r.width - 33));
        await p.evaluate(() => {
          state.page.sections[0].layoutKey = "text-2col";
          renderCanvas();
        });
        await p.evaluate(() => SS.setDevice("desktop"));
        await p.waitForFunction(
          () => StudioCanvas.document.defaultView.innerWidth > 768,
        );
        r = await measure();
        assert(Math.abs(r.children[0].width / r.children[1].width - 4) < 0.05);
        return r;
      },
    );
    await check(
      "Tablet preview retains desktop columns and phone preview uses the mobile arrangement",
      async () => {
        await p.evaluate(() => SS.setDevice("tablet"));
        await p.waitForFunction(() =>
          StudioCanvas.document
            .getElementById("cv-wrap")
            .classList.contains("dev-tablet"),
        );
        const tablet = await measure();
        assert(Math.abs(tablet.children[0].top - tablet.children[1].top) < 1);
        assert(
          Math.abs(tablet.children[0].width / tablet.children[1].width - 4) <
            0.05,
        );
        await p.evaluate(() => SS.setDevice("mobile"));
        const phone = await measure();
        assert(phone.children[1].top > phone.children[0].top);
        await p.evaluate(() => SS.setDevice("desktop"));
        await p.waitForFunction(
          () => StudioCanvas.document.defaultView.innerWidth > 768,
        );
        return { tablet, phone };
      },
    );
    await check(
      "Keep desktop proportions retains 80/20 at 320, 360, 390 and 430px",
      async () => {
        await p
          .getByLabel("Mobile arrangement", { exact: true })
          .selectOption("desktop");
        const results = [];
        for (const width of [320, 360, 390, 430]) {
          await p.setViewportSize({ width, height: 900 });
          const r = await measure();
          assert(Math.abs(r.children[0].top - r.children[1].top) < 1);
          assert(
            Math.abs(r.children[0].width / r.children[1].width - 4) < 0.06,
          );
          assert(r.documentWidth <= r.viewport);
          results.push({ width, ...r });
        }
        await p.screenshot({
          path: path.join(shots, "02-phone-keep-proportions.png"),
        });
        return results;
      },
    );
    async function openPhoneProps() {
      if (
        !(await p
          .locator("#props")
          .evaluate((el) => el.classList.contains("mob-active")))
      )
        await p.locator('#tab-bar .tb[data-tab="props"]').click();
    }
    await check(
      "Phone Properties has accessible 44px controls with no horizontal overflow",
      async () => {
        await p.setViewportSize({ width: 390, height: 900 });
        await openPhoneProps();
        await p
          .getByLabel("Mobile arrangement", { exact: true })
          .selectOption("wrap");
        await p.waitForFunction(() => {
          const t = getComputedStyle(
            document.getElementById("props"),
          ).transform;
          return t === "none" || Math.abs(new DOMMatrixReadOnly(t).m42) < 0.1;
        });
        const results = [];
        for (const width of [320, 360, 390, 430]) {
          await p.setViewportSize({ width, height: 900 });
          const r = await p.locator(".ss-layout-controls").evaluate((el) => ({
            width: el.clientWidth,
            scroll: el.scrollWidth,
            controls: [...el.querySelectorAll("input,select,button")].map(
              (e) => ({
                height: e.getBoundingClientRect().height,
                left: e.getBoundingClientRect().left,
                right: e.getBoundingClientRect().right,
              }),
            ),
            viewport: innerWidth,
          }));
          assert(r.scroll <= r.width);
          assert(
            r.controls.every(
              (e) =>
                e.height >= 43.9 &&
                e.left >= -0.1 &&
                e.right <= r.viewport + 0.1,
            ),
            JSON.stringify(r),
          );
          results.push(r);
        }
        await p.setViewportSize({ width: 390, height: 900 });
        await p
          .getByLabel("Minimum column width (px)", { exact: true })
          .scrollIntoViewIfNeeded();
        await p.screenshot({ path: path.join(shots, "03-phone-controls.png") });
        return results;
      },
    );
    await check(
      "Wrap responds to available space and the minimum width can be changed on a phone",
      async () => {
        const input = p.getByLabel("Minimum column width (px)", {
          exact: true,
        });
        await input.fill("180");
        await input.press("Tab");
        await p
          .getByRole("button", { name: "Preview phone layout", exact: true })
          .click();
        assert(
          !(await p
            .locator("#props")
            .evaluate((el) => el.classList.contains("mob-active"))),
        );
        let r = await measure();
        assert(r.children[1].top > r.children[0].top);
        await p.setViewportSize({ width: 700, height: 900 });
        await p.evaluate(() => SS.setDevice("desktop"));
        await p.waitForFunction(
          () =>
            StudioCanvas.document.querySelector("#sec-0 > .ss-sec-body")
              .clientWidth > 500,
        );
        r = await measure();
        assert(Math.abs(r.children[1].top - r.children[0].top) < 1);
        await p.setViewportSize({ width: 390, height: 900 });
        await openPhoneProps();
        await p
          .getByLabel("Minimum column width (px)", { exact: true })
          .fill("120");
        await p
          .getByLabel("Minimum column width (px)", { exact: true })
          .press("Tab");
        await p
          .getByRole("button", { name: "Preview phone layout", exact: true })
          .click();
        r = await measure();
        assert(Math.abs(r.children[1].top - r.children[0].top) < 1);
        assert(r.children.every((c) => c.width >= 120));
        await p.screenshot({ path: path.join(shots, "04-phone-wrap.png") });
        return r;
      },
    );
    await check(
      "Horizontal scrolling preserves the authored grid and contains overflow",
      async () => {
        await openPhoneProps();
        await p
          .getByLabel("Mobile arrangement", { exact: true })
          .selectOption("scroll");
        await p
          .getByLabel("Minimum layout width (px)", { exact: true })
          .fill("900");
        await p
          .getByLabel("Minimum layout width (px)", { exact: true })
          .press("Tab");
        await p
          .getByRole("button", { name: "Preview phone layout", exact: true })
          .click();
        const r = await measure();
        assert(r.scroll > r.width);
        assert(Math.abs(r.children[0].width / r.children[1].width - 4) < 0.05);
        assert(r.documentWidth <= r.viewport);
        await canvas.locator("#sec-0 > .ss-sec-body").focus();
        await canvas.locator("#sec-0 > .ss-sec-body").press("ArrowRight");
        assert(
          (await canvas
            .locator("#sec-0 > .ss-sec-body")
            .evaluate((el) => el.scrollLeft)) > 0,
        );
        return r;
      },
    );
    await check(
      "Responsive settings persist through save, reload and project JSON",
      async () => {
        await p.reload();
        await p.waitForFunction(() => state.page.sections.length > 0);
        const r = await p.evaluate(() => ({
          section: state.page.sections[0],
          project: getProjectSnapshot(),
        }));
        assert.equal(r.section.mobileLayout, "scroll");
        assert.equal(r.section.mobileScrollWidth, 900);
        assert.equal(r.section.desktopColumns, "80% 20%");
        assert.equal(r.project.pages[0].sections[0].mobileMinColumnWidth, 120);
        return {
          mode: r.section.mobileLayout,
          width: r.section.mobileScrollWidth,
        };
      },
    );
    await check(
      "Use layout defaults resets overrides without changing blocks",
      async () => {
        await p.evaluate(() => SS.selectSection(0));
        await openPhoneProps();
        await p
          .getByRole("button", { name: "Use layout defaults", exact: true })
          .click();
        const r = await p.evaluate(() => ({
          section: state.page.sections[0],
          mode: document.getElementById("ss-mobile-arrangement").value,
        }));
        assert.equal(r.mode, "stack");
        assert(!r.section.desktopColumns && !r.section.mobileLayout);
        assert.equal(r.section.blocks.length, 2);
        return r.mode;
      },
    );
    await p.evaluate(() => {
      const base = state.page.sections[0];
      state.page.sections = ["stack", "wrap", "desktop", "scroll"].map(
        (mode, i) => ({
          ...JSON.parse(JSON.stringify(base)),
          customId: "Layout" + i,
          desktopColumns: "4fr 1fr",
          mobileLayout: mode,
          mobileMinColumnWidth: 180,
          mobileScrollWidth: 900,
        }),
      );
      state.page.sections.push({
        layoutKey: "text-full",
        customId: "DataTable",
        padding: "16px",
        blocks: [
          {
            role: "text",
            tool: "Streams/html",
            content:
              '<table style="width:900px"><caption>Team comparison</caption><thead><tr>' +
              ["Team", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
                .map((x) => "<th>" + x + "</th>")
                .join("") +
              "</tr></thead><tbody><tr>" +
              [
                "Design",
                "Planning",
                "Research",
                "Sketches",
                "Review",
                "Delivery",
              ]
                .map((x) => "<td>" + x + "</td>")
                .join("") +
              "</tr></tbody></table>",
          },
        ],
      });
      state.page.customTools = [
        {
          id: "custom-responsive",
          name: "Nested responsive grid",
          structure: {
            sections: [
              {
                ...JSON.parse(JSON.stringify(base)),
                desktopColumns: "4fr 1fr",
                mobileLayout: "desktop",
              },
            ],
          },
        },
      ];
      state.page.sections.push({
        layoutKey: "text-full",
        padding: "16px",
        blocks: [{ role: "content", tool: "custom-responsive", content: null }],
      });
      state.sel = null;
      renderAll();
      save();
      mobTab("canvas");
    });
    await check(
      "Tables retain native table rows and columns with a focusable horizontal scroll region",
      async () => {
        const table = canvas.locator("#sec-4 table");
        const r = await table.evaluate((el) => ({
          display: getComputedStyle(el).display,
          rows: el.rows.length,
          columns: el.rows[0].cells.length,
          region: {
            role: el.closest(".ss-block-body").getAttribute("role"),
            tab: el.closest(".ss-block-body").tabIndex,
            width: el.closest(".ss-block-body").clientWidth,
            scroll: el.closest(".ss-block-body").scrollWidth,
          },
        }));
        assert.equal(r.display, "table");
        assert.equal(r.rows, 2);
        assert.equal(r.columns, 6);
        assert.equal(r.region.role, "region");
        assert.equal(r.region.tab, 0);
        assert(r.region.scroll > r.region.width);
        const region = canvas.getByRole("region", { name: "Team comparison" });
        await region.focus();
        await region.press("ArrowRight");
        await p.waitForTimeout(180);
        assert((await region.evaluate((el) => el.scrollLeft)) > 0);
        await p.screenshot({ path: path.join(shots, "05-phone-table.png") });
        return r;
      },
    );
    await check(
      "Nested layouts inherit their own mobile setting without widening the page",
      async () => {
        const r = await canvas
          .locator("#sec-5 .ss-tool-layout")
          .evaluate(rects);
        assert(Math.abs(r.children[0].width / r.children[1].width - 4) < 0.05);
        assert(r.documentWidth <= r.viewport);
        return r;
      },
    );
    await check(
      "Nested section settings can be managed through the phone Properties sheet",
      async () => {
        await p.evaluate(() => {
          SS.enterToolEditor("custom-responsive");
          SS.selectSection(0);
        });
        await openPhoneProps();
        await p
          .getByLabel("Mobile arrangement", { exact: true })
          .selectOption("wrap");
        await p
          .getByLabel("Minimum column width (px)", { exact: true })
          .fill("200");
        await p
          .getByLabel("Minimum column width (px)", { exact: true })
          .press("Tab");
        await p
          .getByLabel("Mobile arrangement", { exact: true })
          .selectOption("desktop");
        await p
          .getByRole("button", { name: "Preview phone layout", exact: true })
          .click();
        await canvas
          .getByRole("button", { name: "← Back to page", exact: true })
          .click();
        const section = await p.evaluate(
          () =>
            state.page.customTools.find((t) => t.id === "custom-responsive")
              .structure.sections[0],
        );
        assert.equal(section.mobileLayout, "desktop");
        assert.equal(section.mobileMinColumnWidth, 200);
        return {
          mode: section.mobileLayout,
          min: section.mobileMinColumnWidth,
        };
      },
    );
    await check(
      "Tabs affect phone presentation only and desktop shows every column",
      async () => {
        await p.evaluate(() => {
          SS.updateSecProp(0, "mobileLayout", "tabs");
        });
        assert(!(await canvas.locator("#block-0-1").isVisible()));
        await canvas.locator("#sec-0 .ss-tab-btn").nth(1).click();
        assert(await canvas.locator("#block-0-1").isVisible());
        await p.setViewportSize({ width: 1440, height: 1000 });
        await p.evaluate(() => SS.setDevice("desktop"));
        await p.waitForFunction(
          () => StudioCanvas.document.defaultView.innerWidth > 768,
        );
        assert(await canvas.locator("#block-0-0").isVisible());
        assert(await canvas.locator("#block-0-1").isVisible());
        assert(!(await canvas.locator("#sec-0 .ss-mobile-tabs").isVisible()));
        return true;
      },
    );
    await check("Nested tabs can be switched independently", async () => {
      await p.evaluate(() => {
        state.page.customTools[0].structure.sections[0].mobileLayout = "tabs";
        renderCanvas();
      });
      await p.setViewportSize({ width: 390, height: 900 });
      const nested = canvas.locator("#sec-5 .ss-tool-layout");
      assert(
        !(await nested.locator(":scope > .ss-tool-child").nth(1).isVisible()),
      );
      await nested.locator(".ss-tab-btn").nth(1).click();
      assert(
        await nested.locator(":scope > .ss-tool-child").nth(1).isVisible(),
      );
      return true;
    });
    await check(
      "Carousel is scoped to mobile and restores the desktop grid",
      async () => {
        await p.evaluate(() => SS.updateSecProp(0, "mobileLayout", "carousel"));
        let r = await measure();
        assert.equal(r.display, "flex");
        assert(r.scroll > r.width);
        await p.setViewportSize({ width: 1440, height: 1000 });
        await p.evaluate(() => SS.setDevice("desktop"));
        await p.waitForFunction(
          () => StudioCanvas.document.defaultView.innerWidth > 768,
        );
        r = await measure();
        assert.equal(r.display, "grid");
        assert(Math.abs(r.children[0].width / r.children[1].width - 4) < 0.05);
        return r;
      },
    );
    await check(
      "Invalid imported layout values cannot become CSS or attributes",
      async () => {
        const r = await p.evaluate(() =>
          StudioSecurity.model({
            desktopColumns: "1fr; background:url(https://bad.test)",
            mobileLayout: 'desktop" onclick="bad()',
            mobileMinColumnWidth: { bad: 1 },
            mobileScrollWidth: 1e99,
          }),
        );
        assert.equal(r.desktopColumns, "");
        assert.equal(r.mobileLayout, "");
        assert.equal(r.mobileMinColumnWidth, 180);
        assert.equal(r.mobileScrollWidth, 2400);
        return r;
      },
    );
    await p.evaluate(() => {
      SS.updateSecProp(0, "mobileLayout", "stack");
      state.page.customTools[0].structure.sections[0].mobileLayout = "desktop";
      renderCanvas();
      save();
    });
    const file = path.join(root, "artifacts/responsive-layout-export.html"),
      pending = p.waitForEvent("download");
    await p.evaluate(() => SS.exportHTML());
    await (await pending).saveAs(file);
    const exported = await newTestPage(browser, {
      viewport: { width: 390, height: 900 },
    });
    exported.on("pageerror", (e) => pageErrors.push(e.message));
    await exported.goto("file://" + file);
    await check(
      "Exported stack, wrap, keep and scroll match the phone canvas",
      async () => {
        const results = [];
        for (let i = 0; i < 4; i++) {
          const r = await exported.locator("#sec-" + i).evaluate(rects);
          if (i < 2) assert(r.children[1].top > r.children[0].top);
          else assert(Math.abs(r.children[0].top - r.children[1].top) < 1);
          if (i >= 2)
            assert(
              Math.abs(r.children[0].width / r.children[1].width - 4) < 0.05,
            );
          if (i === 3) assert(r.scroll > r.width);
          assert(r.documentWidth <= r.viewport);
          results.push(r);
        }
        return results;
      },
    );
    await check(
      "Exported tables and nested layouts retain their structures",
      async () => {
        const table = await exported.locator("#sec-4 table").evaluate((el) => ({
          rows: el.rows.length,
          cols: el.rows[0].cells.length,
          region: el.closest(".ss-block-body").getAttribute("role"),
          scroll: el.closest(".ss-block-body").scrollWidth,
          width: el.closest(".ss-block-body").clientWidth,
        }));
        assert.equal(table.rows, 2);
        assert.equal(table.cols, 6);
        assert.equal(table.region, "region");
        assert(table.scroll > table.width);
        const nested = await exported
          .locator("#sec-5 .ss-tool-layout")
          .evaluate(rects);
        assert(
          Math.abs(nested.children[0].width / nested.children[1].width - 4) <
            0.05,
        );
        await exported.screenshot({
          path: path.join(shots, "06-export-phone.png"),
        });
        return { table, nested };
      },
    );
    await check(
      "Exported mobile arrangements leave desktop widths intact",
      async () => {
        const results = [];
        for (const width of [768, 1024, 1440]) {
          await exported.setViewportSize({ width, height: 1000 });
          for (let i = 0; i < 4; i++) {
            const r = await exported.locator("#sec-" + i).evaluate(rects);
            assert(
              Math.abs(r.children[0].width / r.children[1].width - 4) < 0.05,
            );
            assert(Math.abs(r.children[0].top - r.children[1].top) < 1);
            results.push(r);
          }
        }
        return results;
      },
    );
    await exported.close();
    await p.close();
  } finally {
    await browser.close();
  }
  const report = {
    checks,
    passed: checks.filter((c) => c.ok).length,
    failed: checks.filter((c) => !c.ok).length,
    pageErrors,
  };
  fs.writeFileSync(
    path.join(root, "artifacts/SECTION-LAYOUT-RESULTS.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  if (report.failed || pageErrors.length) process.exitCode = 1;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
