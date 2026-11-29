/* Browser policy aligned with Qbix embed hard denials; Studio permits safe styles and SVG. */
const createDOMPurify = require("dompurify"),
  purifier = createDOMPurify(window),
  policy = require("../security/policy.json");
const nativeExecutor = require("./native-executor");
const sectionLayouts = require("./section-layouts");
const badKeys = new Set(["__proto__", "constructor", "prototype"]);
const reserved =
  /^(?:ss-|cv-|block-|sec-|app$|hd$|props$|palette$|document$|window$)/i;
const docProps = new Set([
  "cookie",
  "domain",
  "forms",
  "images",
  "links",
  "scripts",
  "body",
  "head",
  "documentelement",
  "defaultview",
  "location",
  "title",
  "url",
  "referrer",
  "write",
  "writeln",
  "open",
  "close",
  "createelement",
  "queryselector",
  "queryselectorall",
]);
function url(value, kind = "image") {
  let s = String(value || "").trim();
  if (/[\u0000-\u001f\u007f]/.test(s)) return "";
  if (s[0] === "#") return s;
  if (
    /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i.test(s)
  )
    return s;
  if (kind === "navigation" && /^(mailto:|tel:)/i.test(s)) return s;
  if (/^(?:javascript|vbscript|data|blob|file|filesystem):/i.test(s)) return "";
  try {
    const u = new URL(s, location.href);
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
      return "";
    return u.href;
  } catch (_) {
    return "";
  }
}
function css(value) {
  const el = document.createElement("span");
  el.style.cssText = String(value || "");
  const out = [];
  for (let i = 0; i < el.style.length; i++) {
    const n = el.style[i],
      v = el.style.getPropertyValue(n);
    if (
      /^(?:behavior|-moz-binding)$/.test(n) ||
      /[<>{}\\]/.test(v) ||
      /(?:url|image-set|cross-fade|paint|expression)\s*\(/i.test(v) ||
      /@(?:import|namespace)/i.test(v)
    )
      continue;
    out.push(
      n +
        ":" +
        v +
        (el.style.getPropertyPriority(n) ? " !important" : "") +
        ";",
    );
  }
  return out.join("");
}
purifier.addHook("uponSanitizeAttribute", (node, d) => {
  const n = d.attrName.toLowerCase(),
    v = d.attrValue;
  if (
    /^on/i.test(n) ||
    policy.blockedAttributes.includes(n) ||
    /^data-(?:ss-|q-|tool-instance|child-id|studio-|export-)/i.test(n)
  ) {
    d.keepAttr = false;
    return;
  }
  if (
    (n === "id" || n === "name") &&
    (docProps.has(String(v).toLowerCase()) || reserved.test(v))
  ) {
    d.keepAttr = false;
    return;
  }
  if (n === "style") {
    d.attrValue = css(v);
    return;
  }
  if (["href", "src", "poster", "cite", "xlink:href"].includes(n)) {
    const x = url(v, n.includes("href") ? "navigation" : "image");
    if (!x) d.keepAttr = false;
    else d.attrValue = x;
  }
  if (n === "srcset") d.keepAttr = false;
  if (n === "target") d.attrValue = "_blank";
});
purifier.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName && node.tagName.toLowerCase() === "a") {
    node.setAttribute("rel", "noopener noreferrer");
    node.setAttribute("target", "_blank");
  }
  if (node.classList)
    for (const name of Array.from(node.classList))
      if (/^(?:Q_tool$|ss-|blk-|sec-|cv-)/i.test(name))
        node.classList.remove(name);
});
function html(input) {
  const s = String(input == null ? "" : input);
  if (new TextEncoder().encode(s).length > policy.maxHTMLBytes)
    throw new RangeError("Page HTML exceeds 4 MiB");
  return purifier.sanitize(s, {
    USE_PROFILES: { html: true, svg: true, svgFilters: true },
    FORBID_TAGS: policy.forbidTags,
    ADD_ATTR: ["contenteditable", "draggable"],
    ALLOW_DATA_ATTR: true,
    ALLOW_ARIA_ATTR: true,
    SANITIZE_DOM: true,
  });
}
function text(v) {
  return String(v == null ? "" : v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
function clone(v, depth = 0, budget = { nodes: 0 }) {
  if (depth > 40 || ++budget.nodes > 100000)
    throw new RangeError("Project structure exceeds limit");
  if (v === null || ["boolean", "number", "string"].includes(typeof v))
    return v;
  if (Array.isArray(v)) return v.map((x) => clone(x, depth + 1, budget));
  if (!v || typeof v !== "object") return null;
  const out = Object.create(null);
  for (const k of Object.keys(v)) {
    if (badKeys.has(k)) throw new TypeError("Blocked project key: " + k);
    out[k] = clone(v[k], depth + 1, budget);
  }
  return out;
}
function identifier(v, fallback = "") {
  return String(v || fallback)
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, 120);
}
function plain(v) {
  return String(v == null ? "" : v)
    .replace(/[<>"`]/g, "")
    .slice(0, 5000);
}
function model(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  if (bytes.length > policy.maxProjectBytes)
    throw new RangeError("Project exceeds 8 MiB");
  const result = clone(value);
  function walk(v) {
    if (!v || typeof v !== "object") return;
    for (const k of Object.keys(v)) {
      if (k === "importDevices") v[k] = Array.isArray(v[k]) ? [...new Set(v[k].filter(d => ["desktop","tablet","mobile"].includes(d)))] : [];
      else if (k === "desktopColumns") v[k] = sectionLayouts.columns(v[k]);
      else if (k === "mobileMinColumnWidth")
        v[k] = sectionLayouts.number(v[k], 180, 120, 1200);
      else if (k === "mobileScrollWidth")
        v[k] = sectionLayouts.number(v[k], 720, 320, 2400);
      else if (k === "mobileLayout")
        v[k] = sectionLayouts.modes.includes(v[k]) ? v[k] : "";
      else if (typeof v[k] === "string") {
        if (k === "content" || k === "template") v[k] = html(v[k]);
        else if (k === "customCSS") v[k] = css(v[k]);
        else if (k === "customId") v[k] = identifier(v[k]);
        else if (k === "cssClass") v[k] = v[k].replace(/[^A-Za-z0-9_ -]/g, "");
        else if (k === "mobileDisplay")
          v[k] = [
            "",
            "inline",
            "accordion",
            "dropdown",
            "drawer",
            "hidden",
          ].includes(v[k])
            ? v[k]
            : "";
        else if (["padding", "gap", "fontFamily"].includes(k))
          v[k] = v[k].replace(/[<>"'{};\\]/g, "");
        else if (["id", "tool", "role", "layoutKey"].includes(k))
          v[k] = v[k].replace(/[^A-Za-z0-9_/:. -]/g, "");
        else if (
          [
            "title",
            "name",
            "desc",
            "description",
            "icon",
            "cat",
            "category",
            "mobileTriggerLabel",
            "ariaLabel",
            "role",
            "layoutKey",
            "tool",
            "id",
          ].includes(k)
        )
          v[k] = plain(v[k]);
      } else if (k === "assets" && Array.isArray(v[k]))
        v[k] = v[k]
          .filter((a) => a && url(a.src))
          .map((a) => ({
            id: String(a.id || "").replace(/[^A-Za-z0-9_-]/g, ""),
            src: url(a.src),
            name: plain(a.name),
            alt: String(a.alt || "").slice(0, 300),
          }));
      else if (k === "seo" && v[k] && typeof v[k] === "object") {
        for (const n of Object.keys(v[k]))
          v[k][n] = n === "ogImage" ? url(v[k][n]) : plain(v[k][n]);
      } else if (k === "classStyles" && v[k] && typeof v[k] === "object") {
        const styles = Object.create(null);
        for (const c of Object.keys(v[k]))
          if (/^[A-Za-z_][\w-]*$/.test(c)) styles[c] = css(v[k][c]);
        v[k] = styles;
      } else if (k === "toolOptions" && v[k] && typeof v[k] === "object") {
        function options(o) {
          for (const a of Object.keys(o)) {
            if (typeof o[a] === "string") o[a] = plain(o[a]);
            else if (o[a] && typeof o[a] === "object") options(o[a]);
          }
        }
        options(v[k]);
      } else if (k === "classes" && Array.isArray(v[k]))
        v[k] = v[k]
          .map((x) => String(x).replace(/[^\w-]/g, ""))
          .filter(Boolean);
      else if (k === "fonts" && Array.isArray(v[k]))
        v[k] = v[k]
          .filter((f) => f && url(f.url, "style"))
          .map((f) => ({
            name: plain(f.name),
            family: String(f.family || "").replace(/[<>"'{};\\]/g, ""),
            url: url(f.url, "style"),
          }));
      else walk(v[k]);
    }
  }
  walk(result);
  return result;
}
function domPolicy() {
  return {
    sanitizeHTML: html,
    framework: false,
    url: (ctx) => ({
      allow:
        !!url(ctx.url, ctx.purpose === "navigation" ? "navigation" : "image") &&
        (ctx.purpose === "navigation" || resourceAllowed(ctx.url)),
      url: url(ctx.url, ctx.purpose === "navigation" ? "navigation" : "image"),
    }),
  };
}
module.exports = {
  html,
  css,
  url,
  text,
  model,
  identifier,
  domPolicy,
  policy: Object.freeze(policy),
  version: "1.0",
};
// Preserve the editor's live object references (nested tool scopes point into this graph).
function cleanPage(page) {
  const clean = model(page);
  function merge(to, from) {
    for (const k of Object.keys(from)) {
      if (
        from[k] &&
        typeof from[k] === "object" &&
        to[k] &&
        typeof to[k] === "object" &&
        Array.isArray(to[k]) === Array.isArray(from[k])
      )
        merge(to[k], from[k]);
      else to[k] = from[k];
    }
    for (const k of Object.keys(to)) if (!(k in from)) delete to[k];
    if (Array.isArray(to)) to.length = from.length;
  }
  merge(page, clean);
  return page;
}
function runHandler(source, scope, root) {
  return new Promise((resolve, reject) => {
    let session;
    try {
      session = SafeScript.debug(source, scope, {
        ...executionOptions(),
        dom: { root, policy: domPolicy() },
        pauseOn: "before",
        maxOps: 100000,
        onFinish: (v) =>
          queueMicrotask(() => {
            try {
              session.commit();
              resolve(v);
            } catch (e) {
              reject(e);
            }
          }),
        onError: reject,
      });
      session.continue();
    } catch (e) {
      reject(e);
    }
  });
}
module.exports.cleanPage = cleanPage;
module.exports.sectionLayouts = sectionLayouts;
module.exports.runHandler = runHandler;
function executionOptions() {
  return { cooperative: true, nativeExecutor: nativeExecutor.execute };
}
module.exports.executionOptions = executionOptions;
module.exports.configureNativeWorker = nativeExecutor.configure;
module.exports.nativeWorkerStats = nativeExecutor.stats;
// A trusted embedding app configures these capabilities; project JSON cannot configure them.
let host = null;
function isSharedPreview() {
  return typeof state !== "undefined" && state._sharedPreview === true;
}
module.exports.isAllowedTool = (id) =>
  !!(!isSharedPreview() && host && host.tools.includes(id));
module.exports.configureHost = (options) => {
  if (!options || typeof options !== "object")
    throw new TypeError("Expected host configuration");
  const previousHost = host;
  const previousOrigins = module.exports.resourceOrigins().join(" ");
  host = Object.freeze({
    captureImport: typeof options.captureImport === "function" ? options.captureImport : null,
    publish: typeof options.publish === "function" ? options.publish : null,
    capabilities: Object.freeze(
      Object.assign(Object.create(null), options.capabilities || {}),
    ),
    resourceOrigins: options.resourceOrigins
      ? Object.freeze(options.resourceOrigins.map((v) => new URL(v).origin))
      : null,
    tools: Object.freeze((options.tools || []).slice()),
    validateToolOptions:
      typeof options.validateToolOptions === "function"
        ? options.validateToolOptions
        : null,
  });
  if (
    window.StudioCanvas &&
    previousOrigins !== module.exports.resourceOrigins().join(" ")
  ) {
    try {
      window.StudioCanvas.reset();
    } catch (error) {
      host = previousHost;
      throw error;
    }
    if (typeof window.renderAll === "function") window.renderAll();
  }
};
module.exports.capabilities = () => {
  const out = Object.create(null);
  if (host && !isSharedPreview())
    for (const key of ["Users", "Streams"])
      if (key in host.capabilities) out[key] = host.capabilities[key];
  return out;
};
module.exports.toolOptions = (id, options) => {
  if (!module.exports.isAllowedTool(id))
    throw new Error("Tool is outside the trusted host catalog: " + id);
  const clean = model(options || {});
  if (!host.validateToolOptions)
    throw new Error("Native tools require host option validation");
  const validated = host.validateToolOptions(id, clean);
  if (
    !validated ||
    typeof validated !== "object" ||
    typeof validated.then === "function"
  )
    throw new Error("Host must return validated tool options synchronously");
  return validated;
};
module.exports.publish = async (project) => {
  if (!host || !host.publish)
    throw new Error(
      "Connected publication requires a trusted server validation-and-save endpoint",
    );
  const clean = model(project);
  (function validate(v, parent) {
    if (!v || typeof v !== "object") return;
    for (const k of Object.keys(v)) {
      if (parent === "handlers" && typeof v[k] === "string" && v[k].trim()) {
        const r = SafeScript.validate(v[k]);
        if (!r.ok) throw new Error("Invalid SafeScript handler: " + k);
      } else validate(v[k], k);
    }
  })(clean, "project");
  const response = await host.publish(clean);
  if (!response || response.saved !== true)
    throw new Error("Server did not confirm validated publication");
  return response;
};
// Resource grants are editor/host preferences, never fields accepted from a project.
const resourceGrants = new Set(),
  previewGrants = new Set();
try {
  for (const origin of JSON.parse(
    localStorage.getItem("ss-resource-origins") || "[]",
  )) {
    const u = new URL(origin);
    if (["https:", "http:"].includes(u.protocol) && u.origin === origin)
      resourceGrants.add(origin);
  }
} catch (_) {}
function resourceAllowed(value) {
  const s = String(value || "");
  if (
    s[0] === "#" ||
    /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/i.test(s)
  )
    return true;
  try {
    const o = new URL(s, location.href).origin;
    if (isSharedPreview()) return previewGrants.has(o);
    return host && host.resourceOrigins
      ? host.resourceOrigins.includes(o)
      : resourceGrants.has(o);
  } catch (_) {
    return false;
  }
}
module.exports.resourceAllowed = resourceAllowed;
module.exports.resourceOrigins = () =>
  isSharedPreview()
    ? [...previewGrants]
    : host && host.resourceOrigins
      ? [...host.resourceOrigins]
      : [...resourceGrants];
module.exports.allowResourceOrigin = (value) => {
  const u = new URL(value);
  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
    throw new Error("Only HTTP(S) resource origins can be allowed");
  if (host && host.resourceOrigins && !host.resourceOrigins.includes(u.origin))
    throw new Error("This resource origin is outside the host policy");
  if (isSharedPreview()) {
    previewGrants.add(u.origin);
    return;
  }
  resourceGrants.add(u.origin);
  try {
    localStorage.setItem(
      "ss-resource-origins",
      JSON.stringify([...resourceGrants]),
    );
  } catch (_) {}
};
module.exports.framePolicy = () => {
  const origins = module.exports.resourceOrigins().join(" ");
  return (
    "default-src 'none'; script-src 'none'; style-src 'unsafe-inline' " +
    origins +
    "; img-src data: blob: " +
    origins +
    "; media-src data: blob: " +
    origins +
    "; font-src data: " +
    origins +
    "; connect-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"
  );
};
module.exports.exportPolicy = (nonce) => {
  const origins = module.exports.resourceOrigins().join(" ");
  return (
    "default-src 'none'; script-src 'nonce-" +
    nonce +
    "' 'unsafe-eval'; script-src-attr 'none'; style-src 'unsafe-inline' " +
    origins +
    "; img-src data: " +
    origins +
    "; media-src data: " +
    origins +
    "; font-src data: " +
    origins +
    "; worker-src blob:; connect-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"
  );
};
// Included in HTML exports; user source remains JSON data and is passed only to SafeScript.
module.exports.startExport = function startExport(project) {
  const root = document.getElementById("ss-export-root"),
    tools = project.tools || [];
  sectionLayouts.prepare(root);
  const events = {
    onClick: "click",
    onMouseover: "mouseenter",
    onHover: "mouseenter",
    onLeave: "mouseleave",
    onFocus: "focus",
    onBlur: "blur",
    onScroll: "scroll",
    onChange: "change",
    onInput: "input",
    onSubmit: "submit",
  };
  root.addEventListener("submit", (event) => event.preventDefault());
  root.addEventListener(
    "click",
    (event) => {
      const tab = event.target.closest("[data-export-tab]");
      if (tab && root.contains(tab)) {
        const section = tab.closest(".ss-page-section");
        const index = Number(tab.dataset.exportTab);
        section
          .querySelectorAll(":scope > .ss-mobile-tabs .ss-tab-btn")
          .forEach((el, i) => el.classList.toggle("active", i === index));
        section
          .querySelectorAll(":scope > .block")
          .forEach(
            (el, i) =>
              (el.dataset.mobileTab = i === index ? "active" : "inactive"),
          );
        event.stopPropagation();
      }
      const trigger = event.target.closest("[data-export-toggle]");
      if (!trigger || !root.contains(trigger)) return;
      event.stopPropagation();
      const block = trigger.closest("[data-mobile]");
      if (block.dataset.mobile !== "drawer") {
        const section = block.closest("[data-mobile-layout]");
        if (
          section &&
          section.dataset.mobileLayout === "accordion" &&
          !block.classList.contains("expanded")
        )
          section
            .querySelectorAll(".expanded")
            .forEach((el) => el.classList.remove("expanded"));
        block.classList.toggle("expanded");
        return;
      }
      const marker = document.createComment("drawer position");
      block.before(marker);
      const overlay = document.createElement("div"),
        sheet = document.createElement("div"),
        handle = document.createElement("button");
      overlay.className = "ss-drawer-overlay";
      sheet.className = "ss-drawer-sheet";
      handle.className = "ss-drawer-handle";
      handle.setAttribute("aria-label", "Close content drawer");
      sheet.append(handle, block);
      overlay.append(sheet);
      root.append(overlay);
      function close(e) {
        if (e.target !== overlay && e.target !== handle) return;
        marker.replaceWith(block);
        overlay.remove();
        document.body.style.overflow = "";
      }
      overlay.addEventListener("click", close);
      requestAnimationFrame(() => overlay.classList.add("open"));
      document.body.style.overflow = "hidden";
    },
    true,
  );
  function executable(code) {
    const m = code.match(/^(?:\s|\/\*[\s\S]*?\*\/)*function\s+([\w$]+)\s*\(/);
    return m ? code + "\nreturn " + m[1] + "(event,context);" : code;
  }
  function scopeFor(container) {
    const scope = Object.create(null);
    for (const el of container.querySelectorAll("[data-ss-id]")) {
      if (
        container !== root &&
        el.closest("[data-tool-instance]") !== container
      )
        continue;
      scope[el.dataset.ssId] = el;
    }
    return scope;
  }
  function install(container, sections, handlers, nested) {
    function node(si, bi) {
      if (!nested)
        return container.querySelector(
          bi === null ? "#sec-" + si : "#block-" + si + "-" + bi,
        );
      const sec = sections[si],
        id =
          bi === null
            ? sec.customId || "Section" + (si + 1)
            : (sec.customId || "Section" + (si + 1)) +
              "_" +
              ((sec.blocks[bi] || {}).customId || "Block" + (bi + 1));
      return [
        ...container.querySelectorAll("[data-child-id],[data-ss-id]"),
      ].find(
        (e) =>
          (e.dataset.childId === id || e.dataset.ssId === id) &&
          e.closest("[data-tool-instance]") === container,
      );
    }
    for (const [key, code] of Object.entries(handlers || {})) {
      const m = key.match(/^(\d+):(\d+|section):(on\w+)$/);
      if (!m || !events[m[3]]) continue;
      const si = +m[1],
        bi = m[2] === "section" ? null : +m[2],
        el = node(si, bi);
      if (!el) continue;
      el.addEventListener(events[m[3]], (event) => {
        if (event.type === "submit") event.preventDefault();
        event.stopPropagation();
        const scope = scopeFor(container);
        scope.event = {
          type: event.type,
          target: event.target.tagName,
          x: event.clientX,
          y: event.clientY,
        };
        scope.context = {
          block: el,
          section: node(si, null) || container,
          page: root,
          tool: nested ? container : null,
          children: nested ? scopeFor(container) : null,
        };
        StudioSecurity.runHandler(executable(code), scope, root).catch((e) =>
          console.error("SafeScript handler:", e.message),
        );
      });
    }
  }
  install(root, project.page.sections, project.page.handlers, false);
  for (const el of root.querySelectorAll("[data-studio-tool-id]")) {
    const tool = tools.find((t) => t.id === el.dataset.studioToolId);
    if (tool && tool.structure)
      install(el, tool.structure.sections, tool.structure.handlers, true);
  }
};

module.exports.previewResourceURL = (value) =>
  resourceAllowed(value)
    ? url(value)
    : "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";

// This editor-only adapter is never included in untrusted handler capabilities.
module.exports.importer = require('./intelligent-import')(module.exports);
module.exports.hasImportCapture = () => !!(host && host.captureImport);
module.exports.captureImport = async (url, signal) => {
  if (!host || !host.captureImport) throw new Error('No capture service is connected. Upload captures or paste HTML instead.');
  const source = module.exports.importer.sourceURL(url);
  if (!source) throw new Error('Enter the original page URL first.');
  const result = await host.captureImport({url: source, devices: module.exports.importer.devices.map(d => ({...d})), signal});
  if (signal && signal.aborted) throw new Error('Import cancelled.');
  if (!result || !Array.isArray(result.captures)) throw new Error('Capture service must return a captures array.');
  return result;
};
