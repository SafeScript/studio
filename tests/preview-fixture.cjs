// Explicit test harness for the isolated canvas. Browser evaluations use StudioDocument;
// Playwright locators for page content enter the canvas frame.
function withCanvas(page) {
  const locate = page.locator.bind(page);
  page.locator = (selector, options) => {
    if (
      typeof selector === "string" &&
      /^(?:#(?:block-|sec-|cv-frame(?:\s|$)|ss-debug-projection)|\.ss-(?:section|tool-layout|tool-child)|\.cv-tour-start)/.test(
        selector,
      )
    )
      return page.frameLocator("#ss-canvas-frame").locator(selector, options);
    return locate(selector, options);
  };
  return page;
}
module.exports = { withCanvas };
