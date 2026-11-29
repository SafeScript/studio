// Optional test dependency only. Runtime integrations use the host's own Qbix classes.
const fs = require("fs"),
  path = require("path");
const ref = require("../security/policy.json").qbixBase;
const destination = path.resolve(__dirname, "qbix-reference");
const files = {
  "Embed.json": "platform/plugins/Q/config/Q/Embed.json",
  "Exception.php": "platform/plugins/Q/classes/Q/Embed/Exception.php",
  "Expression.php": "platform/plugins/Q/classes/Q/Embed/Expression.php",
  "Sanitizer.php": "platform/plugins/Q/classes/Q/Embed/Sanitizer.php",
  LICENSE: "LICENSE",
};
(async () => {
  fs.mkdirSync(destination, { recursive: true });
  for (const [name, source] of Object.entries(files)) {
    const response = await fetch(
      "https://raw.githubusercontent.com/Qbix/Platform/" + ref + "/" + source,
    );
    if (!response.ok)
      throw new Error(
        "Qbix reference download failed: " +
          name +
          " (" +
          response.status +
          ")",
      );
    fs.writeFileSync(path.join(destination, name), await response.text());
  }
  fs.writeFileSync(
    path.join(destination, "SOURCE.json"),
    JSON.stringify(
      { repository: "Qbix/Platform", commit: ref, files },
      null,
      2,
    ),
  );
  console.log("Fetched pinned Qbix embed reference into " + destination);
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
