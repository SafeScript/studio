const assert = require("assert").strict,
  fs = require("fs"),
  path = require("path");
const { JSDOM } = require("jsdom"),
  SafeScript = require("../safescript");
const checks = [];
function check(name, fn) {
  try {
    const detail = fn();
    checks.push({ name, ok: true, detail });
    console.log("PASS", name);
  } catch (error) {
    checks.push({ name, ok: false, error: error.stack });
    console.error("FAIL", name, error.message);
  }
}
function run(source, policy) {
  const dom = new JSDOM('<div id="root"><p>Original</p></div>'),
    root = dom.window.document.getElementById("root");
  const errors = [];
  const session = SafeScript.debug(
    source,
    { context: { block: root } },
    {
      dom: { root, policy },
      pauseOn: "before",
      onError: (e) => errors.push(e.message),
    },
  );
  session.continue();
  if (session.state === "finished" && !errors.length) session.commit();
  return { root, session, errors };
}
check("The base DOM sanitizer checks descendants of unknown wrappers", () => {
  const { root, session } = run(
    'context.block.innerHTML = "<unknown><img src=x onerror=parent.__probe=1><p>Kept</p></unknown>";',
    {},
  );
  assert.equal(session.state, "finished");
  assert(root.innerHTML.includes("Kept"));
  assert(!root.innerHTML.includes("onerror"));
  return root.innerHTML;
});
check("A host HTML hook cannot relax SafeScript hard denials", () => {
  const { root, session } = run('context.block.innerHTML = "Ignored";', {
    sanitizeHTML: () =>
      '<script>parent.__probe=1</script><p onclick="parent.__probe=1">Kept</p>',
  });
  assert.equal(session.state, "finished");
  assert(root.innerHTML.includes("Kept"));
  assert(!root.innerHTML.includes("<script"));
  assert(!root.innerHTML.includes("onclick"));
  return root.innerHTML;
});
check("Escaped CSS URLs fail before a DOM mutation commits", () => {
  const { root, session, errors } = run(
    'context.block.style.background = "u\\\\72l(https://denied.example/)";',
    {},
  );
  assert(errors.some((e) => e.includes("forbidden pattern")));
  assert.equal(root.style.background, "");
  return { state: session.state, errors, background: root.style.background };
});
check("Standalone DOM sessions have a usable scoped Q stub", () => {
  const { session } = run("return typeof Q.activate;", {});
  assert.equal(session.state, "finished");
  assert(session.domContext.scope.Q);
  return { state: session.state };
});
const report = {
  checks,
  passed: checks.filter((x) => x.ok).length,
  failed: checks.filter((x) => !x.ok).length,
};
fs.writeFileSync(
  path.join(__dirname, "../artifacts/DOM-POLICY-RESULTS.json"),
  JSON.stringify(report, null, 2),
);
if (report.failed) process.exitCode = 1;
