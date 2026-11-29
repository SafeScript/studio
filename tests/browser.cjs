const { chromium } = require("playwright");
const packed = require("@sparticuz/chromium").default;

// Keep browser security enabled. The serverless distribution includes convenience
// flags that would invalidate tests of origins, CSP and iframe sandboxing.
async function launchBrowser() {
  const args = packed.args.filter(
    (arg) =>
      ![
        "--disable-web-security",
        "--allow-running-insecure-content",
        "--disable-site-isolation-trials",
      ].includes(arg) &&
      !arg.startsWith("--disable-features=") &&
      !arg.startsWith("--enable-features="),
  );
  return chromium.launch({
    headless: true,
    executablePath: await packed.executablePath(),
    args,
  });
}
async function newTestPage(browser, options) {
  const page = await browser.newPage(options);
  // Functional fixtures do not depend on public fonts or media endpoints.
  // Security tests install explicit routes for their resource-grant probes.
  await page.route(/^https?:\/\//, (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  return page;
}
module.exports = { launchBrowser, newTestPage };
