const fs = require("fs"),
  path = require("path"),
  assert = require("assert").strict,
  SS = require("../safescript");
const { launchBrowser, newTestPage } = require("./browser.cjs");
const root = path.resolve(__dirname, ".."),
  checks = [],
  pageErrors = [];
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
function execute(source, debug, options = {}) {
  if (!debug) return SS.run(source, {}, options);
  return new Promise((resolve, reject) => {
    const s = SS.debug(
      source,
      {},
      { ...options, onFinish: resolve, onError: reject },
    );
    s.continue();
  });
}
(async () => {
  const attacks = [
    ["array allocation", "return Array.from({length:200000}).length;"],
    [
      "extracted Array.from",
      "var from=Array.from;return from({length:200000}).length;",
    ],
    ["string repeat", 'return "x".repeat(2000000).length;'],
    ["call alias", 'return "x".repeat.call("x",2000000).length;'],
    ["apply alias", 'return "x".repeat.apply("x",[2000000]).length;'],
    ["bound alias", 'return "x".repeat.bind("x")(2000000).length;'],
    ["array length", "var a=[]; a.length=200000; return a.length;"],
    ["compound array length", "var a=[]; a.length+=200000; return a.length;"],
    [
      "Object.assign length",
      "var a=[];Object.assign(a,{length:200000});return a.length;",
    ],
    [
      "nested flatten expansion",
      "var a=[1]; for(var i=0;i<20;i++){a=[a,a];} return a.flat(30).length;",
    ],
    [
      "serialized shared references",
      'var a="abc"; for(var i=0;i<20;i++){a=[a,a];}return JSON.stringify(a).length;',
    ],
    [
      "extracted JSON.stringify",
      'var stringify=JSON.stringify;var a="abc";for(var i=0;i<20;i++){a=[a,a];}return stringify(a).length;',
    ],
  ];
  for (const debug of [false, true])
    for (const [name, source] of attacks)
      await check(
        (debug ? "Debugger: " : "Normal execution: ") +
          name +
          " is bounded before allocation",
        async () => {
          await assert.rejects(
            () => execute(source, debug, { maxMemory: 65536 }),
            /memory|budget/,
          );
          return { rejected: true, maxMemory: 65536 };
        },
      );
  await check(
    "Guarded length writes preserve evaluation order, values, and short circuiting",
    async () => {
      const cases = [
        [
          "var n=0;var a=[1];function get(){n++;return a;}get().length+=2;return n+':'+a.length;",
          "1:3",
        ],
        ["var a=[1];var old=a.length++;return old+':'+a.length;", "1:2"],
        [
          "var o={length:'2'};var old=o.length++;return typeof old+':'+old+':'+o.length;",
          "number:2:3",
        ],
        ["var a=[];var n=0;a.length&&=(n++);return n+':'+a.length;", "0:0"],
        ["var a=[1];var n=0;a.length||=(n++);return n+':'+a.length;", "0:1"],
        [
          "var __ssLength0=3;var a=[1];a.length+=__ssLength0;return a.length;",
          4,
        ],
        [
          "function two(){return 2;}var a=[1];a.length+=two();return a.length;",
          3,
        ],
      ];
      for (const debug of [false, true])
        for (const [source, expected] of cases)
          assert.equal(await execute(source, debug), expected);
      return { modes: 2, cases: cases.length };
    },
  );
  await check(
    "Ordinary native calls preserve values and array identity",
    async () => {
      for (const debug of [false, true]) {
        assert.equal(
          await execute('return "hello".repeat(2);', debug),
          "hellohello",
        );
        assert.equal(
          await execute(
            "var a={n:1}; var b=[a].slice(); return b[0]===a;",
            debug,
          ),
          true,
        );
      }
      return true;
    },
  );
  const browser = await launchBrowser();
  async function checkedPage() {
    const page = await newTestPage(browser);
    page.on("pageerror", (error) => pageErrors.push(error.message));
    return page;
  }
  try {
    await check(
      "Protected string, JSON and regex calls return correct results",
      async () => {
        const p = await checkedPage();
        await p.goto("file://" + path.join(root, "index.html"));
        const r = await p.evaluate(async () => {
          const values = [];
          for (const source of [
            'return "hello".toUpperCase();',
            'return JSON.parse("{\\"n\\":7}").n;',
            'return /^a+$/.test("aaa");',
            'var re=/a/y;re.lastIndex=1;var match="ba".match(re);return match[0]+":"+re.lastIndex;',
            'var re=/a/g;re.lastIndex=1;var match=re.exec("ba");return match[0]+":"+re.lastIndex;',
          ])
            values.push(
              await StudioSecurity.runHandler(source, {}, StudioCanvas.root),
            );
          return { values, worker: StudioSecurity.nativeWorkerStats() };
        });
        await p.close();
        assert.deepEqual(r.values, ["HELLO", 7, true, "a:2", "a:2"]);
        assert(r.worker.completed >= 5);
        return r;
      },
    );
    await check(
      "A real backtracking regex cannot block the editor",
      async () => {
        const p = await checkedPage();
        await p.goto("file://" + path.join(root, "index.html"));
        const r = await p.evaluate(async () => {
          let pulses = 0,
            error = "",
            value;
          const timer = setInterval(() => pulses++, 10),
            started = performance.now();
          try {
            value = await StudioSecurity.runHandler(
              'return /(a|aa)+$/.test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!");',
              {},
              StudioCanvas.root,
            );
          } catch (e) {
            error = e.message;
          }
          clearInterval(timer);
          return {
            error,
            value,
            pulses,
            elapsed: performance.now() - started,
            stats: StudioSecurity.nativeWorkerStats(),
          };
        });
        await p.close();
        assert(r.value === false || r.error.includes("timed out"));
        assert(r.pulses > 0);
        assert(r.elapsed < 3000);
        return r;
      },
    );
    await check(
      "Protected operations reject callbacks instead of falling back to the editor thread",
      async () => {
        const p = await checkedPage();
        await p.goto("file://" + path.join(root, "index.html"));
        const error = await p.evaluate(async () => {
          try {
            await StudioSecurity.runHandler(
              'return "abc".replace(/b/,function(){return "d";});',
              {},
              StudioCanvas.root,
            );
          } catch (e) {
            return e.message;
          }
        });
        await p.close();
        assert(
          /callbacks are not supported|callback adapter/.test(error),
          error,
        );
        return { error };
      },
    );
    await check("Missing worker support fails closed", async () => {
      const p = await checkedPage();
      await p.addInitScript(() => {
        window.Worker = undefined;
      });
      await p.goto("file://" + path.join(root, "index.html"));
      const error = await p.evaluate(async () => {
        try {
          await StudioSecurity.runHandler(
            'return "abc".toUpperCase();',
            {},
            StudioCanvas.root,
          );
        } catch (e) {
          return e.message;
        }
      });
      await p.close();
      assert(error.includes("worker support"));
      return { error };
    });
    await check(
      "A stuck native worker is terminated while the editor stays responsive",
      async () => {
        const p = await checkedPage();
        await p.goto("file://" + path.join(root, "index.html"));
        const r = await p.evaluate(async () => {
          let pulses = 0;
          const timer = setInterval(() => pulses++, 10);
          StudioSecurity.configureNativeWorker(
            "self.postMessage({ready:true});self.onmessage=()=>{while(true){}};",
          );
          let error = "";
          try {
            await StudioSecurity.runHandler(
              'return "abc".toUpperCase();',
              {},
              StudioCanvas.root,
            );
          } catch (e) {
            error = e.message;
          }
          clearInterval(timer);
          return { error, pulses, stats: StudioSecurity.nativeWorkerStats() };
        });
        await p.close();
        assert(r.error.includes("timed out"));
        assert(r.pulses > 0);
        assert.equal(r.stats.terminated, 1);
        return r;
      },
    );
    await check(
      "Shared previews cannot send authenticated GETs, even with saved grants",
      async () => {
        const context = await browser.newContext();
        await context.addCookies([
          {
            name: "session",
            value: "fixture",
            domain: "studio-final.test",
            path: "/",
            httpOnly: true,
            sameSite: "Strict",
          },
        ]);
        const p = await context.newPage(),
          requests = [];
        p.on("pageerror", (error) => pageErrors.push(error.message));
        await p.addInitScript(() =>
          localStorage.setItem(
            "ss-resource-origins",
            JSON.stringify(["http://studio-final.test"]),
          ),
        );
        await p.route("**/*", (route) => {
          const u = new URL(route.request().url());
          if (u.origin === "http://studio-final.test" && u.pathname === "/")
            return route.fulfill({
              contentType: "text/html",
              body: fs.readFileSync(path.join(root, "index.html"), "utf8"),
            });
          if (u.pathname === "/authenticated-probe")
            requests.push(route.request().headers().cookie || "");
          return route.fulfill({ status: 404, body: "" });
        });
        const payload = {
          type: "preview",
          page: {
            title: "Untrusted preview",
            sections: [
              {
                layoutKey: "text-full",
                blocks: [
                  {
                    role: "content",
                    tool: "Streams/html",
                    content: '<img src="/authenticated-probe">',
                  },
                ],
              },
            ],
          },
          handlers: {},
          tools: [],
        };
        await p.goto(
          "http://studio-final.test/#ss-preview=" +
            Buffer.from(JSON.stringify(payload)).toString("base64url"),
        );
        await p.waitForFunction(
          () => typeof state !== "undefined" && state._sharedPreview,
        );
        await p.waitForTimeout(150);
        const policy = await p.evaluate(
          () =>
            StudioCanvas.document.querySelector(
              'meta[http-equiv="Content-Security-Policy"]',
            ).content,
        );
        assert.deepEqual(requests, []);
        assert(!policy.includes("http://studio-final.test"));
        await context.close();
        return { requests, policy };
      },
    );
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
    path.join(root, "artifacts/FINAL-HARDENING-RESULTS.json"),
    JSON.stringify(report, null, 2),
  );
  if (report.failed || pageErrors.length) process.exitCode = 1;
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
