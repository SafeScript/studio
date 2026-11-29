const { launchBrowser, newTestPage } = require("./browser.cjs");
const { chromium } = require("playwright"),
  packed = require("@sparticuz/chromium").default,
  assert = require("assert").strict,
  fs = require("fs"),
  path = require("path");
const root = path.resolve(__dirname, ".."),
  vectors = require("./security/vectors.json");
(async () => {
  const browser = await launchBrowser(),
    page = await newTestPage(browser, { viewport: { width: 1280, height: 900 } }),
    errors = [],
    checks = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.dismiss());
  async function check(name, fn) {
    try {
      let detail = await fn();
      checks.push({ name, ok: true, detail });
      console.log("PASS", name);
    } catch (e) {
      checks.push({ name, ok: false, error: e.stack });
      console.log("FAIL", name, e.message);
    }
  }
  await page.goto("file://" + path.join(root, "index.html"));
  await page.waitForFunction(() => window.SS && window.StudioSecurity);
  await check(
    "Canvas is a script-disabled frame with restrictive resource policy",
    async () => {
      const r = await page.evaluate(() => ({
        sandbox: StudioCanvas.frame.getAttribute("sandbox"),
        policy: StudioCanvas.document.querySelector("meta[http-equiv]").content,
        documentSeparate: StudioCanvas.root.ownerDocument !== document,
      }));
      assert.equal(r.sandbox, "allow-same-origin");
      assert(r.policy.includes("script-src 'none'"));
      assert(r.policy.includes("form-action 'none'"));
      assert(r.documentSeparate);
      return r;
    },
  );
  await check(
    "Unknown external resources are blocked until an explicit editor grant",
    async () => {
      let requests = 0;
      await page.route("https://approved-resource.test/**", (route) => {
        requests++;
        return route.fulfill({ status: 404, body: "" });
      });
      await page.evaluate(() => {
        state.page.sections = [
          {
            layoutKey: "text-full",
            blocks: [
              {
                role: "content",
                tool: "Streams/html",
                content:
                  '<img src="https://approved-resource.test/image.png" alt="Resource test">',
              },
            ],
          },
        ];
        renderAll();
      });
      await page.waitForTimeout(100);
      assert.equal(requests, 0);
      await page.locator("#ss-resource-status button").click();
      assert(
        await page
          .locator("#manage-dlg-body")
          .innerText()
          .then((s) => s.includes("https://approved-resource.test")),
      );
      await page
        .getByRole("button", { name: "Allow origin", exact: true })
        .click();
      await page.waitForTimeout(100);
      assert(requests > 0);
      const r = await page.evaluate(() => ({
        allowed: StudioSecurity.resourceAllowed(
          "https://approved-resource.test/image.png",
        ),
        sandbox: StudioCanvas.frame.getAttribute("sandbox"),
      }));
      assert(r.allowed);
      assert.equal(r.sandbox, "allow-same-origin");
      await page.evaluate(() => SS.closeManageDlg());
      return { requestsAfterGrant: requests, ...r };
    },
  );
  await check(
    "Project fields cannot grant external-resource access",
    async () => {
      const r = await page.evaluate(() => {
        state.page.resourceOrigins = ["https://not-granted.test"];
        StudioSecurity.cleanPage(state.page);
        return StudioSecurity.resourceAllowed("https://not-granted.test/pixel");
      });
      assert.equal(r, false);
      return { allowed: r };
    },
  );
  for (const vector of vectors)
    await check("Shared policy: " + vector.name, async () => {
      const r = await page.evaluate((v) => {
        const clean = StudioSecurity.html(v.html),
          t = document.createElement("template");
        t.innerHTML = clean;
        let bad = [];
        for (const el of t.content.querySelectorAll("*")) {
          if (
            [
              "script",
              "iframe",
              "object",
              "embed",
              "style",
              "base",
              "meta",
              "foreignobject",
              "animate",
              "set",
            ].includes(el.localName.toLowerCase())
          )
            bad.push(el.localName);
          for (const a of el.attributes)
            if (
              /^on/i.test(a.name) ||
              a.name === "srcdoc" ||
              /^data-(q-|ss-|studio-)/i.test(a.name) ||
              /javascript\s*:/i.test(a.value) ||
              /url\s*\(/i.test(a.name === "style" ? a.value : "")
            )
              bad.push(a.name);
        }
        return { clean, bad };
      }, vector);
      assert.deepEqual(r.bad, []);
      if (!vector.unsafe) assert(r.clean.length > 10);
      return r;
    });
  await check(
    "Shared preview reproduction cannot execute native HTML handlers",
    async () => {
      const shared = await newTestPage(browser);
      await shared.route("**/*", (route) =>
        route.request().url() === "http://studio-security.test/"
          ? route.fulfill({
              contentType: "text/html",
              body: fs.readFileSync(path.join(root, "index.html"), "utf8"),
            })
          : route.fulfill({ status: 404, body: "" }),
      );
      const payload = {
        type: "preview",
        page: {
          title: "Harmless reproduction",
          sections: [
            {
              layoutKey: "text-full",
              blocks: [
                {
                  role: "content",
                  tool: "Streams/html",
                  content:
                    '<img src="/bad" onerror="window.__probe=1;parent.__probe=1">',
                },
              ],
            },
          ],
        },
        handlers: {},
        tools: [],
      };
      await shared.goto(
        "http://studio-security.test/#ss-preview=" +
          Buffer.from(JSON.stringify(payload)).toString("base64url"),
      );
      await shared.waitForFunction(
        () => typeof state !== "undefined" && state._sharedPreview,
      );
      await shared.waitForTimeout(100);
      const r = await shared.evaluate(() => ({
        parentProbe: window.__probe || 0,
        childProbe: StudioCanvas.document.defaultView.__probe || 0,
        html: StudioCanvas.root.innerHTML,
        shared: state._sharedPreview,
      }));
      assert.equal(r.parentProbe, 0);
      assert.equal(r.childProbe, 0);
      assert(!r.html.includes("onerror"));
      await shared.close();
      return {
        parentProbe: r.parentProbe,
        childProbe: r.childProbe,
        shared: r.shared,
      };
    },
  );
  await check(
    "Browser sandbox blocks an unsanitized HTML insertion too",
    async () => {
      const r = await page.evaluate(async () => {
        const el = StudioCanvas.document.createElement("div");
        el.innerHTML =
          '<img src="https://invalid.example/image" onerror="parent.__probe=1"><script>parent.__probe=1</script>';
        StudioCanvas.root.append(el);
        el.querySelector("img").dispatchEvent(new Event("error"));
        await new Promise((r) => setTimeout(r, 30));
        const result = {
          parentProbe: window.__probe || 0,
          childProbe: StudioCanvas.document.defaultView.__probe || 0,
        };
        el.remove();
        return result;
      });
      assert.equal(r.parentProbe, 0);
      assert.equal(r.childProbe, 0);
      return r;
    },
  );
  await check(
    "Imported metadata cannot inject editor controls or script attributes",
    async () => {
      const r = await page.evaluate(() => {
        const data = {
          type: "project",
          name: "Test",
          pages: [
            {
              id: "home",
              title: '\"><img src=x onerror=window.__probe=1>',
              sections: [
                {
                  layoutKey: "text-full",
                  customId: '\" onclick=window.__probe=1',
                  blocks: [
                    {
                      role: "content",
                      tool: "Streams/html",
                      customId: 'X\" onerror=window.__probe=1',
                      content: "<p>Safe content</p>",
                      toolOptions: {
                        url: '\" autofocus onfocus=window.__probe=1',
                      },
                    },
                  ],
                },
              ],
              handlers: {},
            },
          ],
          tools: [],
        };
        const validated = SS.validateImportData(data);
        state._pendingImport = validated;
        SS.applyValidatedImport();
        SS.selectBlock(0, 0);
        return {
          ok: validated.ok,
          title: state.page.title,
          probe: window.__probe || 0,
          parentImages: document.querySelectorAll("img[onerror]").length,
        };
      });
      assert(r.ok);
      assert.equal(r.probe, 0);
      assert.equal(r.parentImages, 0);
      return r;
    },
  );
  await check("Poisoned project keys are rejected before import", async () => {
    const r = await page.evaluate(() =>
      SS.validateImportData(
        JSON.parse(
          '{"type":"project","pages":[{"sections":[],"__proto__":{"polluted":1}}]}',
        ),
      ),
    );
    assert(!r.ok);
    assert(r.errors.some((e) => e.includes("Blocked")));
    return r.errors;
  });
  await check("Custom CSS stays inside the canvas document", async () => {
    const r = await page.evaluate(() => {
      state.page.classStyles = { Attack: "position:fixed;inset:0;color:red" };
      applyClassStyles();
      return {
        parentHasStyle: !!document.getElementById("ss-class-styles"),
        childHasStyle:
          !!StudioCanvas.document.getElementById("ss-class-styles"),
        editorVisible:
          getComputedStyle(document.getElementById("props")).display !== "none",
      };
    });
    assert(!r.parentHasStyle);
    assert(r.childHasStyle && r.editorVisible);
    return r;
  });
  await check(
    "Quoted CSS values cannot forge trusted editor click actions",
    async () => {
      await page.evaluate(() => {
        const css =
          'font-family:\'" onclick="SS.removeSection(0)" data-x="\';color:red';
        state.page.customTools = [
          {
            id: "css-card",
            name: "CSS card",
            structure: {
              sections: [
                {
                  layoutKey: "text-full",
                  customCSS: css,
                  blocks: [
                    {
                      role: "text",
                      tool: "Streams/html",
                      customCSS: css,
                      content: "<p>Nested CSS</p>",
                    },
                  ],
                },
              ],
            },
          },
        ];
        state.page.sections = [
          {
            layoutKey: "text-full",
            customCSS: css,
            blocks: [
              {
                role: "text",
                tool: "Streams/html",
                customCSS: css,
                content: "<p>Quoted CSS</p>",
              },
              { role: "content", tool: "css-card" },
            ],
          },
        ];
        state.sel = null;
        renderAll();
      });
      const frame = page.frameLocator("#ss-canvas-frame");
      await frame.locator("#block-0-0 .ss-block-body").click();
      await frame.locator(".ss-tool-child p").click();
      const result = await page.evaluate(() => ({
        sections: state.page.sections.length,
        blocks: state.page.sections[0].blocks.length,
        forged: !!StudioCanvas.root.querySelector("[data-x]"),
      }));
      assert.equal(result.sections, 1);
      assert.equal(result.blocks, 2);
      assert(!result.forged);
      return result;
    },
  );
  await check(
    "Debugger object keys are escaped before displaying values in editor HTML",
    async () => {
      const r = await page.evaluate(() => {
        const value = { '<img src=x onerror="window.__probe=1">': 1 };
        const box = document.createElement("div");
        box.innerHTML = formatValue(value).display;
        return {
          html: box.innerHTML,
          images: box.querySelectorAll("img").length,
          text: box.textContent,
        };
      });
      assert.equal(r.images, 0);
      assert(r.text.includes("<img"));
      return r;
    },
  );
  await check(
    "Script-free frame still supports actual selection and editing",
    async () => {
      await page.evaluate(() => deselect());
      await page.frameLocator("#ss-canvas-frame").locator("#block-0-0").click();
      const r = await page.evaluate(() => ({
        kind: state.sel.kind,
        si: state.sel.si,
        bi: state.sel.bi,
      }));
      assert.equal(r.kind, "block");
      await page.getByRole("button", { name: /Edit text/ }).click();
      assert(
        await page
          .frameLocator("#ss-canvas-frame")
          .locator("#block-0-0")
          .evaluate((e) => e.classList.contains("editing")),
      );
      await page.evaluate(() => stopEdit());
      return r;
    },
  );
  await check(
    "Non-recording handlers use the same SafeScript DOM policy",
    async () => {
      const r = await page.evaluate(async () => {
        const block = StudioDocument.getElementById("block-0-0");
        await StudioSecurity.runHandler(
          'context.block.innerHTML = "<unknown><img src=x onerror=parent.__probe=1></unknown><p>Done</p>";',
          { context: { block } },
          StudioCanvas.root,
        );
        return { html: block.innerHTML, probe: window.__probe || 0 };
      });
      assert(r.html.includes("Done"));
      assert(!r.html.includes("onerror"));
      assert.equal(r.probe, 0);
      return r;
    },
  );
  await check(
    "SafeScript cannot obtain the iframe document or parent window",
    async () => {
      const r = await page.evaluate(async () => {
        try {
          await StudioSecurity.runHandler(
            "context.block.ownerDocument.defaultView.parent.__probe = 1;",
            { context: { block: StudioDocument.getElementById("block-0-0") } },
            StudioCanvas.root,
          );
          return { probe: window.__probe || 0, rejected: false };
        } catch (e) {
          return {
            probe: window.__probe || 0,
            rejected: true,
            error: e.message,
          };
        }
      });
      assert(r.rejected);
      assert.equal(r.probe, 0);
      return r;
    },
  );
  await check(
    "Escaped CSS URL values are rejected by SafeScript style writes",
    async () => {
      const r = await page.evaluate(async () => {
        try {
          await StudioSecurity.runHandler(
            'context.block.style.background = "u\\\\72l(https://invalid.example/)";',
            { context: { block: StudioDocument.getElementById("block-0-0") } },
            StudioCanvas.root,
          );
          return false;
        } catch (e) {
          return e.message;
        }
      });
      assert(r);
      return r;
    },
  );
  await check(
    "DOM mutation injection is sanitized in recorded debugger sessions",
    async () => {
      const r = await page.evaluate(async () => {
        const block = StudioDocument.getElementById("block-0-0");
        const s = SafeScript.debug(
          'context.block.innerHTML = "<img src=x onerror=parent.__probe=1>";',
          { context: { block } },
          {
            dom: {
              root: StudioCanvas.root,
              policy: StudioSecurity.domPolicy(),
            },
            pauseOn: "before",
          },
        );
        s.continue();
        await new Promise((r) => setTimeout(r, 20));
        s.commit();
        return {
          state: s.state,
          html: block.innerHTML,
          probe: window.__probe || 0,
        };
      });
      assert.equal(r.state, "finished");
      assert(!r.html.includes("onerror"));
      assert.equal(r.probe, 0);
      return r;
    },
  );
  await check(
    "A malicious tool declaration does not activate an unknown Qbix tool",
    async () => {
      const r = await page.evaluate(() => {
        window.__mountCalls = 0;
        window.Q = {
          Tool: {
            setUpElement() {
              window.__mountCalls++;
              return document.createElement("div");
            },
            from() {
              return null;
            },
          },
          activate(el, done) {
            done();
          },
        };
        state.page.sections = [
          {
            layoutKey: "text-full",
            blocks: [
              {
                role: "content",
                tool: "Admin/Danger",
                content: "<p>Blocked tool</p>",
              },
            ],
          },
        ];
        renderAll();
        SS.setMode("testing");
        const result = {
          calls: window.__mountCalls,
          errors: _ssQbixRuntimeStats.errors.slice(),
        };
        SS.setMode("editing");
        delete window.Q;
        return result;
      });
      assert.equal(r.calls, 0);
      assert(r.errors.some((e) => e.includes("trusted")));
      return r;
    },
  );
  await check(
    "Publication fails closed without a trusted validation-and-save bridge",
    async () => {
      const r = await page.evaluate(async () => {
        try {
          await SS.publishProject();
          return false;
        } catch (e) {
          return e.message;
        }
      });
      assert(r && r.includes("server"));
      return r;
    },
  );
  await check(
    "Trusted host receives normalized JSON and explicitly supplies capabilities",
    async () => {
      const r = await page.evaluate(async () => {
        state.page.sections = [
          {
            layoutKey: "text-full",
            blocks: [
              { role: "content", tool: "Streams/html", content: "<p>Safe</p>" },
            ],
          },
        ];
        let got;
        StudioSecurity.configureHost({
          capabilities: { Users: { userId: "demo" }, window: { bad: true } },
          publish: async (data) => {
            got = data;
            return { saved: true, version: 1 };
          },
        });
        const result = await SS.publishProject(),
          scope = buildElementScope("");
        return {
          saved: result.saved,
          pages: got.pages.length,
          users: scope.Users.userId,
          hasWindow: !!scope.window,
        };
      });
      assert(r.saved && r.pages > 0);
      assert.equal(r.users, "demo");
      assert(!r.hasWindow);
      return r;
    },
  );
  await check(
    "Mobile drawer controls remain outside the rendered content",
    async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator(".tb[data-tab=add]").click();
      const r = await page.evaluate(() => ({
        sheet: document
          .querySelector("#props")
          .classList.contains("mob-active"),
        frameContainsProps: !!StudioCanvas.document.querySelector("#props"),
        width: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      assert(r.sheet && !r.frameContainsProps);
      assert(r.width <= r.client);
      await page.evaluate(() => SS.mobTab("canvas"));
      return r;
    },
  );
  await check("Sanitized imports explain removed native behavior", async () => {
    const r = await page.evaluate(() =>
      SS.validateImportData({
        type: "page",
        page: {
          title: "Import",
          sections: [
            {
              layoutKey: "text-full",
              blocks: [
                {
                  role: "content",
                  tool: "Streams/html",
                  content: '<p onclick="SS.removeSection(0)">Keep text</p>',
                },
              ],
            },
          ],
        },
      }),
    );
    assert(r.ok && r.warnings.some((w) => w.includes("Unsafe markup")));
    assert(!r.data.page.sections[0].blocks[0].content.includes("onclick"));
    return r.warnings;
  });
  await check(
    "Content cannot forge canvas command classes or reserved attributes",
    async () => {
      const r = await page.evaluate(() =>
        StudioSecurity.html(
          '<p class="ss-block Q_tool Article" data-si="0" data-ss-id="Editor" onclick="SS.removeSection(0)">Text</p>',
        ),
      );
      assert(
        r.includes("Article") &&
          !r.includes("ss-block") &&
          !r.includes("Q_tool") &&
          !r.includes("data-ss-id") &&
          !r.includes("onclick"),
      );
      return r;
    },
  );
  await check(
    "A global Q framework does not implicitly enter SafeScript scope",
    async () => {
      const r = await page.evaluate(async () => {
        window.__templateCalls = 0;
        window.Q = {
          Template: {
            set() {
              window.__templateCalls++;
            },
          },
        };
        let error = "";
        try {
          await StudioSecurity.runHandler(
            'Q.Template.set("Global", "Injected");',
            {},
            StudioCanvas.root,
          );
        } catch (e) {
          error = e.message;
        }
        delete window.Q;
        return { calls: window.__templateCalls, error };
      });
      assert.equal(r.calls, 0);
      assert(r.error);
      return r;
    },
  );
  await check(
    "Native tool grants require option validation and cannot widen the host catalog",
    async () => {
      const r = await page.evaluate(() => {
        StudioSecurity.configureHost({ tools: ["Q/rating"] });
        let missing = "";
        try {
          StudioSecurity.toolOptions("Q/rating", { value: 4 });
        } catch (e) {
          missing = e.message;
        }
        const ungranted = StudioSecurity.isAllowedTool("Streams/html");
        StudioSecurity.configureHost({
          tools: ["Q/rating"],
          validateToolOptions(id, options) {
            if (options.value > 5) throw Error("rating exceeds limit");
            return { value: options.value };
          },
        });
        let rejected = "";
        try {
          StudioSecurity.toolOptions("Q/rating", { value: 99 });
        } catch (e) {
          rejected = e.message;
        }
        const accepted = StudioSecurity.toolOptions("Q/rating", {
          value: 4,
          extra: "ignored",
        });
        StudioSecurity.configureHost({});
        return { missing, ungranted, rejected, accepted };
      });
      assert(r.missing && r.rejected && !r.ungranted);
      assert.deepEqual(r.accepted, { value: 4 });
      return r;
    },
  );
  await check(
    "Shared previews receive no native tools or account capabilities",
    async () => {
      const r = await page.evaluate(() => {
        StudioSecurity.configureHost({
          tools: ["Q/rating"],
          capabilities: { Users: { userId: "private" } },
        });
        const previous = state._sharedPreview;
        state._sharedPreview = true;
        try {
          return {
            tool: StudioSecurity.isAllowedTool("Q/rating"),
            capabilities: Object.keys(StudioSecurity.capabilities()),
          };
        } finally {
          state._sharedPreview = previous;
          StudioSecurity.configureHost({});
        }
      });
      assert.equal(r.tool, false);
      assert.deepEqual(r.capabilities, []);
      return r;
    },
  );
  await check(
    "Host resource restrictions replace the policy of every rendered-content frame",
    async () => {
      const r = await page.evaluate(() => {
        StudioSecurity.configureHost({
          resourceOrigins: ["https://host-assets.test"],
        });
        const policies = [...document.querySelectorAll("iframe[sandbox]")].map(
          (f) =>
            f.contentDocument.querySelector(
              'meta[http-equiv="Content-Security-Policy"]',
            ).content,
        );
        const allowed = StudioSecurity.resourceAllowed(
          "https://approved-resource.test/image.png",
        );
        StudioSecurity.configureHost({});
        return { policies, allowed };
      });
      assert(!r.allowed);
      assert(r.policies.length >= 2);
      assert(
        r.policies.every(
          (s) =>
            s.includes("https://host-assets.test") &&
            !s.includes("https://approved-resource.test"),
        ),
      );
      return r;
    },
  );
  const report = {
    checks,
    failures: checks.filter((x) => !x.ok),
    pageErrors: errors,
  };
  fs.writeFileSync(
    path.join(root, "artifacts", "SECURITY-BOUNDARY-RESULTS.json"),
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
  await browser.close();
  if (report.failures.length || errors.length) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
