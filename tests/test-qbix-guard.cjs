// Run against a Qbix reference directory containing Embed.json, Exception.php,
// Expression.php and Sanitizer.php. Native PHP and PHP-WASM 8.3 are supported.
const fs = require("fs"),
  path = require("path"),
  cp = require("child_process"),
  SS = require("../safescript");
const reference = path.resolve(
  process.env.QBIX_EMBED_REFERENCE || path.join(__dirname, "qbix-reference"),
);
if (!fs.existsSync(path.join(reference, "Sanitizer.php")))
  throw Error(
    "Run node tests/fetch-qbix-reference.cjs or set QBIX_EMBED_REFERENCE to the real Qbix embed classes/config reference directory",
  );
const sources = ['context.block.textContent = "Done";', 'eval("1")'];
const validations = Object.fromEntries(
  sources.map((s) => [s, SS.validate(s).ok]),
);
const root = path.resolve(__dirname, ".."),
  bootstrap =
    '<?php $GLOBALS["qbixReference"]=' +
    JSON.stringify(reference) +
    '; $GLOBALS["handlerValidation"]=json_decode(' +
    JSON.stringify(JSON.stringify(validations)) +
    ",true); require " +
    JSON.stringify(path.join(__dirname, "security/qbix-guard.php")) +
    ";";
(async () => {
  let output;
  if (process.env.PHP_WASM === "1") {
    const { PHP } = require("@php-wasm/universal"),
      { loadNodeRuntime } = require("@php-wasm/node");
    const base = path.dirname(require.resolve("@php-wasm/node-8-3"));
    const php = new PHP(
      await loadNodeRuntime("8.3", {
        emscriptenOptions: {
          processId: process.pid,
          locateFile: (f) =>
            path.isAbsolute(f) ? f : path.join(base, "jspi", f),
        },
      }),
    );
    try {
      for (const file of [
        "Exception.php",
        "Expression.php",
        "Sanitizer.php",
        "Embed.json",
      ]
        .map((n) => path.join(reference, n))
        .concat(
          [
            "integrations/QbixProjectGuard.php",
            "security/policy.json",
            "security/tool-catalog.json",
            "tests/security/qbix-guard.php",
            "tests/security/vectors.json",
            "artifacts/IMPORTED-PROJECT-FIXTURE.json",
          ].map((n) => path.join(root, n)),
        )) {
        php.mkdir(path.dirname(file));
        php.writeFile(file, fs.readFileSync(file));
      }
      let r = await php.run({ code: bootstrap });
      if (r.errors) process.stderr.write(r.errors);
      output = r.text;
    } finally {
      php.exit();
    }
  } else
    output = cp.execFileSync(process.env.PHP_BINARY || "php", [], {
      input: bootstrap,
      encoding: "utf8",
    });
  let report = JSON.parse(output);
  fs.writeFileSync(
    path.join(root, "artifacts", "QBIX-GUARD-RESULTS.json"),
    JSON.stringify(
      {
        ...report,
        referenceCommit: "f782c0ef12031e27e2283001188d50f1ebba1079",
        runtime:
          process.env.PHP_WASM === "1" ? "PHP-WASM " + report.phpVersion : "PHP " + report.phpVersion,
      },
      null,
      2,
    ),
  );
  for (const c of report.checks)
    console.log(c.ok ? "PASS" : "FAIL", c.name, c.error || "");
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed }));
  if (report.failed) process.exitCode = 1;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
