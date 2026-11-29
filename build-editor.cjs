const fs = require("fs"),
  path = require("path"),
  esbuild = require("esbuild");
const root = __dirname,
  engine = path.resolve(process.argv[2] || path.join(root, "safescript"));
(async () => {
  const engineOptions = {
    entryPoints: [path.join(engine, "index.js")],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "SafeScript",
    platform: "browser",
    target: "es2020",
    external: ["crypto"],
    logLevel: "warning",
  };
  const built = await esbuild.build(engineOptions);
  const minified = await esbuild.build({ ...engineOptions, minify: true });
  const nativeWorker = await esbuild.build({
    entryPoints: [path.join(root, "src/native-worker.js")],
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target: "es2020",
    external: ["crypto"],
    logLevel: "warning",
  });
  // Refresh the shipped browser distributions from the same patched modules.
  fs.writeFileSync(
    path.join(engine, "safescript.js"),
    built.outputFiles[0].text,
  );
  fs.writeFileSync(
    path.join(engine, "_safescript-bundle.js"),
    built.outputFiles[0].text,
  );
  fs.writeFileSync(
    path.join(engine, "safescript.min.js"),
    minified.outputFiles[0].text,
  );
  const secure = await esbuild.build({
    entryPoints: [path.join(root, "src/studio-security.js")],
    nodePaths: (process.env.NODE_PATH || "").split(path.delimiter),
    bundle: true,
    write: false,
    format: "iife",
    globalName: "StudioSecurity",
    platform: "browser",
    target: "es2020",
    logLevel: "warning",
  });
  const security = (
    secure.outputFiles[0].text +
    "\nStudioSecurity.configureNativeWorker(" +
    JSON.stringify(nativeWorker.outputFiles[0].text).replace(/</g, "\\u003c") +
    ");"
  ).replace(/<\/script/gi, "<\\/script");
  const runtime = built.outputFiles[0].text.replace(
    /<\/script/gi,
    "<\\/script",
  );
  let shell = fs.readFileSync(path.join(root, "src/editor-shell.html"), "utf8");
  shell = shell
    .replace(
      "<!-- CANVAS_BOUNDARY -->",
      "<script>" +
        fs.readFileSync(path.join(root, "src/canvas-boundary.js"), "utf8") +
        "</script>",
    )
    .replace(
      "<!-- STUDIO_SECURITY -->",
      '<script id="ss-security-runtime">' + security + "</script>",
    )
    .replace(
      "<!-- SAFESCRIPT_RUNTIME -->",
      '<script id="ss-engine-runtime">/* SafeScript resumable debugging — generated from included sources */\n' +
        runtime +
        "</script>",
    )
    .replace(
      "<!-- DEBUGGER_STYLES -->",
      "<style>" +
        fs.readFileSync(path.join(root, "src/debugger-ui.css"), "utf8") +
        "</style>",
    )
    .replace(
      "<!-- SECTION_LAYOUT_STYLES -->",
      "<style>" + require("./src/section-layouts").css + "</style>",
    )
    .replace(
      "/* DEBUGGER_UI */",
      fs.readFileSync(path.join(root, "src/debugger-ui.js"), "utf8") +
        "\n" +
        fs.readFileSync(path.join(root, "src/security-ui.js"), "utf8") +
        "\n" +
        fs.readFileSync(path.join(root, "src/quick-start.js"), "utf8") + "\n" +
        fs.readFileSync(path.join(root, "src/import-ui.js"), "utf8") + "\n" + fs.readFileSync(path.join(root, "src/embedded-host.js"), "utf8"),
    );
  // Fail the build if any generated inline script is syntactically invalid.
  const vm = require("vm");
  for (const match of shell.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))
    new vm.Script(match[1]);
  for (const name of ["index.html", "safe-studio-standalone.html"])
    fs.writeFileSync(path.join(root, name), shell);
  console.log("Built both editor entry points from " + engine);
})();
