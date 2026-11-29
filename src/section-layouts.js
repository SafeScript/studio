/* Shared authored layout policy for the canvas, nested tools and HTML exports. */
const modes = [
  "",
  "stack",
  "wrap",
  "desktop",
  "scroll",
  "accordion",
  "tabs",
  "carousel",
];
function number(value, fallback, min, max) {
  const n =
    typeof value === "number" || typeof value === "string"
      ? Number(value)
      : NaN;
  return Number.isFinite(n)
    ? Math.max(min, Math.min(max, Math.round(n)))
    : fallback;
}
function columns(value) {
  if (typeof value !== "string" || value.length > 200) return "";
  const tokens = value.trim().split(/\s+/);
  return tokens.length <= 12 &&
    tokens.every(
      (t) =>
        t === "auto" ||
        (/^(?:\d+(?:\.\d+)?|\.\d+)(?:fr|%|px)$/.test(t) &&
          parseFloat(t) > 0 &&
          parseFloat(t) <= 2400),
    )
    ? tokens.join(" ")
    : "";
}
function settings(sec = {}, layout = {}) {
  const authored = columns(sec.desktopColumns) || columns(layout.grid) || "1fr";
  const grid = authored.split(" ").every((t) => t.endsWith("%"))
    ? authored.replace(/%/g, "fr")
    : authored;
  return {
    mode: modes.includes(sec.mobileLayout)
      ? sec.mobileLayout || "stack"
      : "stack",
    min: number(sec.mobileMinColumnWidth, 180, 120, 1200),
    width: number(sec.mobileScrollWidth, 720, 320, 2400),
    grid,
  };
}
function tracks(grid, width) {
  const tokens = grid.split(" ");
  const fixed = tokens.reduce(
    (n, t) =>
      n +
      (t.endsWith("px")
        ? parseFloat(t)
        : t.endsWith("%")
          ? (width * parseFloat(t)) / 100
          : t === "auto"
            ? 120
            : 0),
    0,
  );
  const fractions = tokens.reduce(
    (n, t) => n + (t.endsWith("fr") ? parseFloat(t) : 0),
    0,
  );
  return tokens.map((t) =>
    t.endsWith("px")
      ? parseFloat(t)
      : t.endsWith("%")
        ? (width * parseFloat(t)) / 100
        : t === "auto"
          ? 120
          : (Math.max(120, width - fixed) * parseFloat(t)) / (fractions || 1),
  );
}
function attributes(sec, layout) {
  const s = settings(sec, layout);
  return ' data-mobile-arrangement="' + s.mode + '"' + importAttributes(sec);
}
function importAttributes(sec) {
  const devices = Array.isArray(sec.importDevices) ? sec.importDevices.filter(d => ['desktop','tablet','mobile'].includes(d)) : [];
  return devices.length ? ' data-import-devices="' + devices.join(' ') + '"' : '';
}
function importRules(prefix, device) {
  return prefix + '[data-import-devices]:not([data-import-devices~="' + device + '"]){display:none!important}';
}
function style(sec, layout) {
  const s = settings(sec, layout),
    widths = tracks(s.grid, s.width);
  return (
    "--ss-column-min:" +
    s.min +
    "px;--ss-scroll-grid:" +
    widths.map((n) => Math.round(n * 100) / 100 + "px").join(" ") +
    ";"
  );
}
function childStyle(sec, layout, index) {
  const s = settings(sec, layout),
    widths = tracks(s.grid, s.width);
  return "--ss-column-weight:" + (widths[index % widths.length] || 1) + ";";
}
function rules(prefix) {
  const p = prefix + ".ss-responsive-section";
  return `
${p}:not([data-mobile-arrangement="desktop"]):not([data-mobile-arrangement="scroll"]):not([data-mobile-arrangement="wrap"]){grid-template-columns:minmax(0,1fr)!important}
${p}[data-mobile-arrangement="wrap"]{display:flex!important;flex-wrap:wrap!important;justify-items:stretch!important}
${p}[data-mobile-arrangement="wrap"]>.ss-block,${p}[data-mobile-arrangement="wrap"]>.block,${p}[data-mobile-arrangement="wrap"]>.ss-tool-child{flex:var(--ss-column-weight,1) 1 0;min-width:min(100%,var(--ss-column-min,180px));max-width:100%;box-sizing:border-box}
${p}[data-mobile-arrangement="scroll"]{grid-template-columns:var(--ss-scroll-grid)!important;overflow-x:auto!important;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}
${p}[data-mobile-arrangement="desktop"]{overflow-x:auto!important}
${p}[data-mobile-arrangement="carousel"]{display:flex!important;overflow-x:auto!important;scroll-snap-type:x mandatory}
${p}[data-mobile-arrangement="carousel"]>.ss-block,${p}[data-mobile-arrangement="carousel"]>.block,${p}[data-mobile-arrangement="carousel"]>.ss-tool-child{flex:0 0 85%;scroll-snap-align:start}
${p}[data-mobile-arrangement="tabs"]>[data-mobile-tab="inactive"]{display:none!important}
${prefix}.ss-mobile-tabs{display:flex}${prefix}.ss-carousel-dots{display:flex}
`;
}
const css = `
${importRules('#cv-wrap.dev-desktop ', 'desktop')}
${importRules('#cv-wrap.dev-tablet ', 'tablet')}
${importRules('#cv-wrap.dev-mobile ', 'mobile')}
@media(min-width:1024px){${importRules('#ss-export-root ', 'desktop')}}
@media(min-width:768px) and (max-width:1023px){${importRules('#ss-export-root ', 'tablet')}}
@media(max-width:767px){${importRules('#ss-export-root ', 'mobile')}}

.ss-layout-controls{min-width:0;margin:14px 0;padding:12px;border:1px solid var(--theme-border);border-radius:10px}
.ss-layout-controls legend{font-size:12px;font-weight:600;color:var(--theme-brand);padding:0 5px}
.ss-layout-controls label{display:block;font-size:12px;margin:10px 0 6px;color:var(--theme-fg)}
.ss-layout-controls input,.ss-layout-controls select{width:100%;min-width:0;min-height:44px;box-sizing:border-box}
.ss-layout-controls p{font-size:11px;line-height:1.5;color:var(--theme-fg-3);margin:7px 0}
.ss-layout-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}.ss-layout-actions button{min-height:44px;flex:1;padding:8px}
.ss-tool-editor-banner{min-width:0;flex-wrap:wrap}.ss-tool-editor-banner>span:nth-child(2){min-width:0;overflow-wrap:anywhere}.ss-tool-editor-banner button{min-height:44px;max-width:100%}
.ss-responsive-section{min-width:0;max-width:100%;box-sizing:border-box}
.ss-responsive-section>.ss-block,.ss-responsive-section>.block,.ss-responsive-section>.ss-tool-child{min-width:0;width:100%;box-sizing:border-box;overflow-wrap:anywhere}
.ss-mobile-tabs,.ss-carousel-dots{display:none}
.ss-mobile-tabs .ss-tab-btn{min-height:44px}
body:not(.preview-mode) .ss-block .ss-mobile-tabs .ss-tab-btn{pointer-events:auto}
:where(.ss-block-body,.ss-tool-child):has(table){overflow-x:auto;overscroll-behavior-x:contain;-webkit-overflow-scrolling:touch}
:where(.ss-block-body,.ss-tool-child) table{max-width:none;min-width:100%}
@media(max-width:767px){
:where(.ss-block-body,.ss-tool-child) table{width:max-content}
${rules(":where(#ss-export-root,#cv-wrap:not(.dev-tablet)) ")}}
${rules("#cv-wrap.dev-mobile ")}
`;
function prepare(root) {
  if (!bound.has(root)) {
    bound.add(root);
    root.addEventListener(
      "click",
      (event) => {
        const tab = event.target.closest("[data-ss-section-tab]");
        if (!tab || !root.contains(tab)) return;
        const section = tab.closest(".ss-responsive-section"),
          index = Number(tab.dataset.ssSectionTab);
        if (!section) return;
        section
          .querySelectorAll(":scope > .ss-mobile-tabs .ss-tab-btn")
          .forEach((button, i) =>
            button.classList.toggle("active", i === index),
          );
        section
          .querySelectorAll(":scope > .ss-tool-child")
          .forEach(
            (block, i) =>
              (block.dataset.mobileTab = i === index ? "active" : "inactive"),
          );
        event.stopPropagation();
      },
      true,
    );
    root.addEventListener("keydown", (event) => {
      const region = event.target.closest(
        "[data-ss-table-region],[data-ss-horizontal-region]",
      );
      if (
        region !== event.target ||
        !["ArrowLeft", "ArrowRight"].includes(event.key) ||
        region.scrollWidth <= region.clientWidth
      )
        return;
      const child = region.querySelector(
        ":scope > .ss-block,:scope > .block,:scope > .ss-tool-child",
      );
      const distance =
        region.dataset.mobileArrangement === "carousel" && child
          ? child.getBoundingClientRect().width
          : 64;
      region.scrollLeft += event.key === "ArrowRight" ? distance : -distance;
      event.preventDefault();
      event.stopPropagation();
    });
  }
  for (const region of root.querySelectorAll(
    '.ss-responsive-section[data-mobile-arrangement="scroll"],.ss-responsive-section[data-mobile-arrangement="carousel"]',
  )) {
    region.tabIndex = 0;
    region.setAttribute("role", "region");
    region.setAttribute("data-ss-horizontal-region", "");
    region.setAttribute("aria-label", "Section content — scroll horizontally");
  }
  for (const table of root.querySelectorAll("table")) {
    const region = table.closest(".ss-block-body,.ss-tool-child");
    if (!region) continue;
    region.tabIndex = 0;
    region.setAttribute("data-ss-table-region", "");
    region.setAttribute("role", "region");
    region.setAttribute(
      "aria-label",
      table.caption?.textContent.trim() ||
        "Table — scroll horizontally when needed",
    );
  }
}
const bound = new WeakSet();
module.exports = {
  modes,
  number,
  columns,
  settings,
  attributes,
  importAttributes,
  style,
  childStyle,
  css,
  prepare,
};
