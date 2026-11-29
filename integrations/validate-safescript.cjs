// Trusted validation helper: JSON on stdin, no source interpolated into shell commands.
const fs = require("fs"),
  SafeScript = require("../safescript");
try {
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  if (!Array.isArray(input) || input.length > 1000)
    throw Error("Expected an array of handler sources");
  const results = input.map((source) => {
    if (typeof source !== "string" || source.length > 1048576)
      return { ok: false, errors: ["Handler size/type limit"] };
    return SafeScript.validate(source);
  });
  process.stdout.write(JSON.stringify(results));
  if (results.some((r) => !r.ok)) process.exitCode = 1;
} catch (e) {
  process.stdout.write(JSON.stringify({ ok: false, error: e.message }));
  process.exitCode = 1;
}
