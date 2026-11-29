const fs = require("fs"),
  path = require("path"),
  cp = require("child_process"),
  crypto = require("crypto"),
  vm = require("vm"),
  assert = require("assert").strict;
const root = path.resolve(__dirname, ".."),
  files = [
    "index.html",
    "safe-studio-standalone.html",
    "safescript/safescript.js",
    "safescript/safescript.min.js",
    "safescript/_safescript-bundle.js",
  ];
const hash = (file) =>
  crypto
    .createHash("sha256")
    .update(fs.readFileSync(path.join(root, file)))
    .digest("hex");
const build = () =>
  cp.execFileSync(process.execPath, ["build-editor.cjs"], {
    cwd: root,
    stdio: "pipe",
  });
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
check(
  "Successive builds are byte-identical across every shipped entry point",
  () => {
    build();
    const first = Object.fromEntries(files.map((file) => [file, hash(file)]));
    build();
    const second = Object.fromEntries(files.map((file) => [file, hash(file)]));
    assert.deepEqual(first, second);
    assert.equal(first["index.html"], first["safe-studio-standalone.html"]);
    assert.equal(
      first["safescript/safescript.js"],
      first["safescript/_safescript-bundle.js"],
    );
    return second;
  },
);
for (const file of ["safescript/safescript.js", "safescript/safescript.min.js"])
  check(
    "Shipped browser API loads and includes the DOM facade types: " + file,
    () => {
      const box = { console, setTimeout, clearTimeout, queueMicrotask };
      vm.runInNewContext(fs.readFileSync(path.join(root, file), "utf8"), box);
      assert(box.SafeScript.validate("var x = 1; return x + 2;").ok);
      assert.equal(box.SafeScript.types.SafeQ, "SafeQ");
      assert.equal(typeof box.SafeScript.debug, "function");
      return {
        bytes: fs.statSync(path.join(root, file)).size,
        sha256: hash(file),
      };
    },
  );
const report = {
  checks,
  passed: checks.filter((c) => c.ok).length,
  failed: checks.filter((c) => !c.ok).length,
};
fs.writeFileSync(
  path.join(root, "artifacts/BUNDLE-VERIFICATION.json"),
  JSON.stringify(report, null, 2) + "\n",
);
if (report.failed) process.exitCode = 1;
