const { launchBrowser, newTestPage } = require("./browser.cjs");
const { chromium } = require("playwright"),
  packed = require("@sparticuz/chromium").default,
  assert = require("assert").strict,
  fs = require("fs"),
  path = require("path");
const root = path.resolve(__dirname, "..");
(async () => {
  console.log("Starting preview interaction checks");
  const b = await launchBrowser(),
    p = await newTestPage(b, { viewport: { width: 1440, height: 1000 } }),
    checks = [],
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(8000);
  p.on("dialog", (d) => d.accept());
  let closing = false;
  function heldMove(x, y) {
    // Chromium's headless CDP can withhold a held-mouse-move acknowledgement in
    // a script-disabled iframe after delivering the event. Send the real input,
    // then await its visible application effect before sending mouse-up below.
    p.mouse.move(x, y, { steps: 1 }).catch((e) => {
      if (!closing) errors.push(e.message);
    });
  }
  async function check(name, fn) {
    try {
      console.log("CHECK", name);
      let detail = await fn();
      checks.push({ name, ok: true, detail });
      console.log("PASS", name);
    } catch (e) {
      checks.push({ name, ok: false, error: e.stack });
      console.log("FAIL", name, e.message);
    }
  }
  await p.goto("file://" + path.join(root, "index.html"));
  const canvas = p.frameLocator("#ss-canvas-frame");
  async function setup() {
    await p.evaluate(() => {
      SS.setMode("editing");
      state.page.sections = [
        {
          layoutKey: "text-2col",
          customId: "Row",
          blocks: [
            {
              role: "text",
              tool: "Streams/html",
              content: '<p style="padding:30px">First</p>',
            },
            {
              role: "text",
              tool: "Streams/html",
              content: '<p style="padding:30px">Second</p>',
            },
          ],
        },
      ];
      state.handlers = {
        "0:0:onClick": 'context.block.textContent = "Changed";',
      };
      state.sel = null;
      renderAll();
    });
  }
  await check(
    "Block drag reorders across iframe coordinates and preserves handler mapping",
    async () => {
      await setup();
      const a = await canvas.locator("#block-0-0").boundingBox(),
        z = await canvas.locator("#block-0-1").boundingBox();
      await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await p.mouse.down();
      await p.waitForFunction(() => _bsState?.lifted === true);
      const lifted = await p.evaluate(() => ({
        lifted: !!_bsState?.lifted,
        sandbox: _bsState?.dragged?.getAttribute("sandbox"),
      }));
      assert(lifted.lifted);
      assert.equal(lifted.sandbox, "allow-same-origin");
      heldMove(z.x + z.width * 0.8, z.y + z.height / 2);
      await p.waitForFunction(
        () => _bsState?.placeholder?.previousElementSibling?.dataset.bi === "1",
      );
      await p.mouse.up();
      await p.waitForTimeout(80);
      const r = await p.evaluate(() => ({
        first: state.page.sections[0].blocks[0].content,
        keys: Object.keys(state.handlers),
      }));
      assert(r.first.includes("Second"));
      assert(r.keys.includes("0:1:onClick"));
      return r;
    },
  );
  await check(
    "Resize handles translate pointer movement correctly",
    async () => {
      await setup();
      await canvas.locator("#block-0-0").click();
      const handle = await canvas
        .locator("#block-0-0 .blk-resize-e")
        .boundingBox();
      assert(handle);
      const before = await canvas.locator("#block-0-0").boundingBox();
      await p.mouse.move(
        handle.x + handle.width / 2,
        handle.y + handle.height / 2,
      );
      await p.mouse.down();
      heldMove(handle.x + handle.width / 2 - 60, handle.y + handle.height / 2);
      await p.waitForFunction(
        () => _resizeState && _resizeState.el.style.width !== "",
      );
      await p.mouse.up();
      const r = await p.evaluate(() => ({
        css: state.page.sections[0].blocks[0].customCSS,
        width:
          StudioDocument.getElementById("block-0-0").getBoundingClientRect()
            .width,
      }));
      assert(r.css.includes("width:"));
      assert(Math.abs(r.width - (before.width - 60)) < 5);
      return r;
    },
  );
  await check(
    "Mobile content drawer stays inside the script-disabled document",
    async () => {
      await p.setViewportSize({ width: 390, height: 844 });
      await p.evaluate(() => {
        state.page.sections = [
          {
            layoutKey: "text-full",
            blocks: [
              {
                role: "text",
                tool: "Streams/html",
                content: "<p>Drawer content</p>",
                mobileDisplay: "drawer",
                mobileTriggerLabel: "Open content",
              },
            ],
          },
        ];
        state.sel = null;
        renderAll();
      });
      await canvas.locator(".ss-accordion-trigger").click();
      const r = await p.evaluate(() => {
        const d = StudioDocument.getElementById("ss-drawer-0-0");
        return {
          exists: !!d,
          owner: d?.ownerDocument === StudioCanvas.document,
          parentLeak: !!document.getElementById("ss-drawer-0-0"),
          text: d?.textContent,
        };
      });
      assert(
        r.exists &&
          r.owner &&
          !r.parentLeak &&
          r.text.includes("Drawer content"),
      );
      await p.waitForFunction(
        () =>
          getComputedStyle(
            StudioCanvas.document.querySelector(".ss-drawer-sheet"),
          ).transform === "matrix(1, 0, 0, 1, 0, 0)",
      );
      // Read animation completion from the trusted parent: the script-disabled
      // child cannot run every animation callback used by CDP's stability probe.
      await canvas.locator(".ss-drawer-handle").click({ force: true });
      await p.waitForTimeout(350);
      assert.equal(await canvas.locator("#ss-drawer-0-0").count(), 0);
      return r;
    },
  );
  await check(
    "HTML export runs page and reusable-tool handlers only through SafeScript",
    async () => {
      await p.setViewportSize({ width: 1440, height: 1000 });
      await p.evaluate(() => {
        state.page.title = "Secure export";
        state.page.sections = [
          {
            layoutKey: "text-full",
            customId: "Hero",
            blocks: [
              {
                role: "action",
                tool: "Streams/html",
                customId: "Action",
                content: '<button id="export-button">Click</button>',
              },
              { role: "content", tool: "custom-card", content: null },
            ],
          },
        ];
        state.page.customTools = [
          {
            id: "custom-card",
            name: "Card",
            structure: {
              sections: [
                {
                  layoutKey: "text-full",
                  customId: "Inner",
                  blocks: [
                    {
                      role: "action",
                      tool: "Streams/html",
                      customId: "Action",
                      content: '<button id="nested-button">Nested</button>',
                    },
                  ],
                },
              ],
              handlers: {
                "0:0:onClick": 'context.block.textContent = "Nested done";',
              },
              classStyles: {},
            },
          },
        ];
        state.handlers = {
          "0:0:onClick":
            'var value = 1; if (value < 2) { context.block.textContent = "Export done"; }',
        };
        renderAll();
      });
      const download = p.waitForEvent("download");
      await p.evaluate(() => SS.exportHTML());
      const d = await download,
        file = path.join(root, "artifacts", "secure-interactive-export.html");
      await d.saveAs(file);
      const e = await newTestPage(b),
        err = [];
      e.on("pageerror", (x) => err.push(x.message));
      await e.goto("file://" + file);
      await e.locator("#export-button").click();
      await e.waitForFunction(() =>
        document
          .getElementById("block-0-0")
          .textContent.includes("Export done"),
      );
      await e.locator("#nested-button").click();
      await e.waitForFunction(() =>
        document
          .querySelector('[data-child-id="Inner_Action"]')
          .textContent.includes("Nested done"),
      );
      assert.deepEqual(err, []);
      const text = await e.locator("#ss-export-root").innerText();
      const csp = await e
        .locator('meta[http-equiv="Content-Security-Policy"]')
        .getAttribute("content");
      assert(
        csp.includes("script-src-attr 'none'") &&
          csp.includes("connect-src 'none'"),
      );
      const injection = await e.evaluate(() => {
        const probe = document.createElement("img");
        probe.setAttribute("onerror", "window.__exportProbe=1");
        document.getElementById("ss-export-root").append(probe);
        probe.dispatchEvent(new Event("error"));
        const script = document.createElement("script");
        script.textContent = "window.__exportProbe=2";
        document.head.append(script);
        return window.__exportProbe || 0;
      });
      assert.equal(injection, 0);
      await e.close();
      return { text, errors: err };
    },
  );
  await check(
    "Export metadata and handler strings cannot terminate trusted scripts",
    async () => {
      await p.evaluate(() => {
        state.page.title = 'Quote\"<img src=x onerror=window.__probe=1>';
        state.page.seo = {
          twitterCard: '\"><img src=x onerror=window.__probe=1>',
        };
        state.page.sections = [
          {
            layoutKey: "text-full",
            blocks: [
              {
                role: "action",
                tool: "Streams/html",
                content: '<button id="literal-button">Literal</button>',
              },
            ],
          },
        ];
        state.page.customTools = [];
        state.handlers = {
          "0:0:onClick":
            'context.block.textContent = "</script><script>window.__probe=1</script>";',
        };
        renderAll();
      });
      const download = p.waitForEvent("download");
      await p.evaluate(() => SS.exportHTML());
      const d = await download,
        file = path.join(root, "artifacts", "secure-literal-export.html");
      await d.saveAs(file);
      const e = await newTestPage(b);
      await e.goto("file://" + file);
      await e.locator("#literal-button").click();
      await e.waitForFunction(() =>
        document.getElementById("block-0-0").textContent.includes("</script>"),
      );
      const r = await e.evaluate(() => ({
        probe: window.__probe || 0,
        text: document.getElementById("block-0-0").textContent,
      }));
      assert.equal(r.probe, 0);
      assert(r.text.includes("<script>window.__probe=1</script>"));
      await e.close();
      return r;
    },
  );
  await check(
    "Mobile HTML export preserves drawer interactions and SafeScript handlers",
    async () => {
      await p.evaluate(() => {
        state.page.title = "Mobile export";
        state.page.customTools = [];
        state.page.sections = [
          {
            layoutKey: "text-full",
            blocks: [
              {
                role: "action",
                tool: "Streams/html",
                mobileDisplay: "drawer",
                mobileTriggerLabel: "Open action",
                content: '<button id="drawer-action">Run action</button>',
              },
            ],
          },
        ];
        state.handlers = {
          "0:0:onClick":
            'context.block.querySelector("button").textContent = "Ran safely";',
        };
        renderAll();
      });
      const pending = p.waitForEvent("download");
      await p.evaluate(() => SS.exportHTML());
      const download = await pending,
        file = path.join(root, "artifacts/secure-mobile-export.html");
      await download.saveAs(file);
      const e = await newTestPage(b, { viewport: { width: 390, height: 844 } }),
        pageErrors = [];
      e.on("pageerror", (error) => pageErrors.push(error.message));
      await e.goto("file://" + file);
      await e.locator("[data-export-toggle]").click();
      await e.locator("#drawer-action").click();
      assert.equal(await e.locator("#drawer-action").innerText(), "Ran safely");
      await e.getByRole("button", { name: "Close content drawer" }).click();
      assert.equal(await e.locator(".ss-drawer-overlay").count(), 0);
      assert.equal(await e.locator(".ss-page-section #block-0-0").count(), 1);
      assert.deepEqual(pageErrors, []);
      await e.close();
      return { handler: "Ran safely", drawerRestored: true, pageErrors };
    },
  );
  await check(
    "Rich-text formatting acts on the canvas selection and survives saving",
    async () => {
      await p.setViewportSize({ width: 1440, height: 1000 });
      await setup();
      await p.evaluate(() => {
        SS.selectBlock(0, 0);
        startEdit(null, 0, 0);
        const block = StudioDocument.getElementById("block-0-0");
        block.focus();
        const range = StudioCanvas.document.createRange();
        range.selectNodeContents(block.querySelector("p"));
        const selection = StudioCanvas.selection();
        selection.removeAllRanges();
        selection.addRange(range);
        _fmtSaveSelection();
      });
      await p.locator('#fmt-bar [data-cmd="bold"]').click();
      const r = await p.evaluate(() => {
        stopEdit();
        return state.page.sections[0].blocks[0].content;
      });
      assert(/<(?:b|strong)\b/i.test(r));
      assert(r.includes("First"));
      return r;
    },
  );
  const report = {
    checks,
    failures: checks.filter((x) => !x.ok),
    pageErrors: errors,
  };
  fs.writeFileSync(
    path.join(root, "artifacts", "PREVIEW-INTERACTION-RESULTS.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify(
      {
        passed: checks.filter((x) => x.ok).length,
        failed: report.failures.length,
        pageErrors: errors,
      },
      null,
      2,
    ),
  );
  closing = true;
  await b.close();
  if (report.failures.length || errors.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
