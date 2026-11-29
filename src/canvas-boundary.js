/* Script-disabled preview: trusted editor listeners and SafeScript drive behavior. */
var StudioCanvas = (function () {
  const native = document,
    get = native.getElementById.bind(native),
    qs = native.querySelector.bind(native),
    qsa = native.querySelectorAll.bind(native);
  let frame = null,
    doc = null,
    root = null,
    ghost = null;
  const listeners = [],
    callbackWrappers = new WeakMap(),
    mirrors = new WeakMap(),
    eventCache = new WeakMap();
  function ensure() {
    if (root && root.isConnected) return root;
    const host = get("cv-frame");
    if (!host) return null;
    frame = native.createElement("iframe");
    frame.id = "ss-canvas-frame";
    frame.title = "Safe Studio isolated canvas";
    frame.setAttribute("sandbox", "allow-same-origin");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.style.cssText =
      "display:block;width:100%;height:300px;border:0;background:transparent";
    host.replaceChildren(frame);
    doc = frame.contentDocument;
    doc.open();
    doc.write(
      '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="cv-wrap"><div id="cv-frame"></div></div></body></html>',
    );
    doc.close();
    const csp = doc.createElement("meta");
    csp.httpEquiv = "Content-Security-Policy";
    csp.content = StudioSecurity.framePolicy();
    doc.head.prepend(csp);
    root = doc.getElementById("cv-frame");
    for (const st of qsa("style")) {
      const copy = doc.createElement("style");
      copy.textContent = st.textContent;
      doc.head.append(copy);
      mirrors.set(st, copy);
    }
    const reset = doc.createElement("style");
    reset.textContent =
      "html,body{height:auto!important;min-height:0!important;overflow:visible!important;margin:0!important;padding:0!important;background:transparent!important}#cv-wrap{margin:0!important;padding:0!important;width:100%!important;max-width:none!important}#cv-frame{min-height:220px!important;border:0!important;box-shadow:none!important}";
    doc.head.append(reset);
    for (const [n, f, o] of listeners) doc.addEventListener(n, f, o);
    doc.addEventListener("click", (e) => {
      if (e.target.closest && e.target.closest("a")) e.preventDefault();
    });
    doc.addEventListener("submit", (e) => e.preventDefault());
    doc.addEventListener("paste", (e) => {
      if (typeof state === "undefined" || !state.editing) return;
      e.preventDefault();
      const raw = e.clipboardData.getData("text/html");
      doc.execCommand(
        "insertHTML",
        false,
        StudioSecurity.html(
          raw || StudioSecurity.text(e.clipboardData.getData("text/plain")),
        ),
      );
    });
    doc.addEventListener("drop", (e) => e.preventDefault());
    new ResizeObserver(fit).observe(root);
    prepareGhost();
    sync();
    return root;
  }
  function coords(e) {
    if (!e || !doc || !e.target || e.target.ownerDocument !== doc) return e;
    if (eventCache.has(e)) return eventCache.get(e);
    const r = frame.getBoundingClientRect(),
      point = (t) =>
        new Proxy(t, {
          get(o, k) {
            if (k === "clientX") return o.clientX + r.left;
            if (k === "clientY") return o.clientY + r.top;
            const v = o[k];
            return typeof v === "function" ? v.bind(o) : v;
          },
        });
    const p = new Proxy(e, {
      get(o, k) {
        if (k === "clientX") return o.clientX + r.left;
        if (k === "clientY") return o.clientY + r.top;
        if (k === "touches" || k === "changedTouches")
          return o[k] == null ? undefined : Array.from(o[k]).map(point);
        const v = o[k];
        return typeof v === "function" ? v.bind(o) : v;
      },
    });
    eventCache.set(e, p);
    eventCache.set(p, p);
    return p;
  }
  function prepareGhost() {
    if (ghost && ghost.isConnected) return ghost;
    const f = native.createElement("iframe");
    f.title = "Page drag preview";
    f.setAttribute("aria-hidden", "true");
    f.setAttribute("sandbox", "allow-same-origin");
    f.setAttribute("referrerpolicy", "no-referrer");
    f.style.cssText = "display:none;border:0;pointer-events:none";
    native.body.append(f);
    const d = f.contentDocument;
    d.open();
    d.write("<!doctype html><html><head></head><body></body></html>");
    d.close();
    const policy = d.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = StudioSecurity.framePolicy();
    d.head.append(policy);
    d.body.style.cssText = "margin:0;background:transparent";
    ghost = f;
    return f;
  }
  function fragmentFrame(content) {
    // Reuse an existing browsing context during pointer input. Creating or
    // navigating an iframe mid-drag can strand Chromium's input acknowledgement.
    const f = prepareGhost(),
      d = f.contentDocument;
    for (const old of d.querySelectorAll("style")) old.remove();
    for (const st of doc.querySelectorAll("style")) {
      const copy = d.createElement("style");
      copy.textContent = st.textContent;
      d.head.append(copy);
    }
    d.body.innerHTML = StudioSecurity.html(content);
    f.style.cssText = "border:0;pointer-events:none";
    return f;
  }
  function releaseFragment(f) {
    if (f !== ghost) return;
    f.style.display = "none";
    f.className = "";
    f.contentDocument.body.replaceChildren();
  }
  function fit() {
    if (!frame || !root) return;
    const h = Math.min(
      100000,
      Math.max(230, Math.ceil(root.getBoundingClientRect().height)),
    );
    if (Math.abs(parseFloat(frame.style.height) - h) > 1)
      frame.style.height = h + "px";
  }
  function sync() {
    if (!doc) return;
    for (const original of native.head.querySelectorAll(
      "style,link[rel=stylesheet]",
    )) {
      let mirror = mirrors.get(original);
      if (!mirror || mirror.ownerDocument !== doc) {
        mirror = original.cloneNode(true);
        if (original.tagName === "LINK") mirror.href = original.href;
        doc.head.append(mirror);
        mirrors.set(original, mirror);
      } else if (
        original.tagName === "STYLE" &&
        mirror.textContent !== original.textContent
      )
        mirror.textContent = original.textContent;
    }
    doc.documentElement.setAttribute(
      "data-theme",
      native.documentElement.getAttribute("data-theme") || "dark",
    );
    doc.documentElement.style.cssText = native.documentElement.style.cssText;
    const wrap = get("cv-wrap");
    doc.getElementById("cv-wrap").className = wrap ? wrap.className : "";
    doc.body.classList.toggle(
      "preview-mode",
      native.body.classList.contains("preview-mode"),
    );
    fit();
  }
  const map = {
    onSectionClick: (e, a) => SS.onSectionClick(e, +a[0]),
    onBlockClick: (e, a) => SS.onBlockClick(e, +a[0], +a[1]),
    onBlockDblClick: (e, a) => SS.onBlockDblClick(e, +a[0], +a[1]),
    moveSection: (e, a) => SS.moveSection(+a[0], +a[1]),
    duplicateSection: (e, a) => SS.duplicateSection(+a[0]),
    removeSection: (e, a) => SS.removeSection(+a[0]),
    onSectionLabelBlur: (e, a, el) => SS.onSectionLabelBlur(+a[0], el),
    switchMobileTab: (e, a) => SS.switchMobileTab(+a[0], +a[1]),
    scrollCarousel: (e, a) => SS.scrollCarousel(+a[0], +a[1]),
    toggleMobileBlock: (e, a) => SS.toggleMobileBlock(e, +a[0], +a[1]),
    onToolDragOver: (e) => SS.onToolDragOver(e),
    onToolDragLeave: (e) => SS.onToolDragLeave(e),
    onToolDrop: (e, a) => SS.onToolDrop(e, +a[0], +a[1]),
    initBlockResize: (e, a) => SS.initBlockResize(e, +a[0], +a[1], a[2]),
    exitToolEditor: () => SS.exitToolEditor(),
    openQuickStart: () => SS.openQuickStart(),
    openLayoutModal: () => SS.openLayoutModal(),
    openTemplateModal: () => SS.openTemplateModal(),
    importJSON: () => SS.importJSON(),
    openCloneModal: () => SS.openCloneModal(),
    startWalkthrough: () => SS.startWalkthrough(),
  };
  function bind(container = root) {
    for (const el of container.querySelectorAll("*"))
      for (const at of Array.from(el.attributes))
        if (/^on/i.test(at.name)) {
          const code = at.value;
          el.removeAttribute(at.name);
          let stop = code.includes("event.stopPropagation()");
          const m = code.match(/SS\.([A-Za-z]+)\(([^)]*)\)/),
            enter = code.includes("event.key==='Enter'");
          if (m && map[m[1]]) {
            const args = m[2]
              .split(",")
              .map((x) => x.trim().replace(/^['"]|['"]$/g, ""))
              .filter((x) => !["event", "this", ""].includes(x));
            if (args.some((x) => !/^(-?\d+|e|s|se)$/.test(x))) continue;
            el.addEventListener(at.name.slice(2), (e) => {
              if (stop) e.stopPropagation();
              map[m[1]](coords(e), args, el);
            });
          } else if (enter)
            el.addEventListener("keydown", (e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                el.blur();
              }
            });
          else if (stop)
            el.addEventListener(at.name.slice(2), (e) => e.stopPropagation());
        }
  }
  function render(h) {
    ensure();
    // Remove the generated editor's inline attributes while the tree is inert.
    // Page content has already passed through StudioSecurity.html().
    const template = doc.createElement("template");
    template.innerHTML = h;
    bind(template.content);
    root.replaceChildren(template.content);
    StudioSecurity.sectionLayouts.prepare(root);
    sync();
  }
  const api = {
    ensure,
    render,
    sync,
    fit,
    bind,
    event: coords,
    fragmentFrame,
    releaseFragment,
    elementFromPoint(x, y) {
      const el = native.elementFromPoint(x, y);
      if (el === frame) {
        const r = frame.getBoundingClientRect();
        return doc.elementFromPoint(x - r.left, y - r.top);
      }
      return el;
    },
    reset() {
      if (
        typeof state !== "undefined" &&
        state.debugSession &&
        (["paused", "running"].includes(state.debugSession.state) ||
          state.debugSession.journal.entries().length > 0)
      )
        throw new Error(
          "Finish or discard the current debug session before changing external-resource permissions",
        );
      if (typeof state !== "undefined" && state.debugSession && window.SS)
        SS.dbgStop();
      document.dispatchEvent(new Event("studio-canvas-reset"));
      if (typeof teardownTestRuntime === "function") teardownTestRuntime();
      if (frame) frame.remove();
      if (ghost) ghost.remove();
      ghost = null;
      root = null;
      doc = null;
      frame = null;
      ensure();
    },
    get document() {
      ensure();
      return doc;
    },
    get root() {
      return ensure();
    },
    get frame() {
      ensure();
      return frame;
    },
    head() {
      ensure();
      return doc.head;
    },
    selection() {
      ensure();
      return doc.getSelection();
    },
    rect(el) {
      const r = el.getBoundingClientRect();
      if (el.ownerDocument === doc) {
        const f = frame.getBoundingClientRect();
        return {
          x: r.x + f.x,
          y: r.y + f.y,
          top: r.top + f.top,
          bottom: r.bottom + f.top,
          left: r.left + f.left,
          right: r.right + f.left,
          width: r.width,
          height: r.height,
        };
      }
      return r;
    },
  };
  new MutationObserver(sync).observe(native.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  new MutationObserver(sync).observe(native.documentElement, {
    attributes: true,
    attributeFilter: ["style", "data-theme"],
  });
  new MutationObserver(sync).observe(native.body, {
    attributes: true,
    attributeFilter: ["class"],
  });
  window.StudioDocument = {
    getElementById(id) {
      if (id === "cv-frame") return ensure();
      return get(id) || (doc && doc.getElementById(id));
    },
    querySelector(s) {
      return qs(s) || (doc && doc.querySelector(s));
    },
    querySelectorAll(s) {
      return [...qsa(s), ...(doc ? doc.querySelectorAll(s) : [])];
    },
    addEventListener(n, f, o) {
      native.addEventListener(n, f, o);
      let wrapped = callbackWrappers.get(f);
      if (!wrapped) {
        wrapped = (e) => f.call(doc, coords(e));
        callbackWrappers.set(f, wrapped);
      }
      listeners.push([n, wrapped, o]);
      if (doc) doc.addEventListener(n, wrapped, o);
    },
    removeEventListener(n, f, o) {
      native.removeEventListener(n, f, o);
      if (doc) doc.removeEventListener(n, callbackWrappers.get(f) || f, o);
      for (let i = listeners.length - 1; i >= 0; i--)
        if (
          listeners[i][0] === n &&
          listeners[i][1] === (callbackWrappers.get(f) || f)
        )
          listeners.splice(i, 1);
    },
    getSelection() {
      return api.selection();
    },
    caretPositionFromPoint(x, y) {
      return doc && doc.caretPositionFromPoint
        ? doc.caretPositionFromPoint(
            x - frame.getBoundingClientRect().left,
            y - frame.getBoundingClientRect().top,
          )
        : null;
    },
    caretRangeFromPoint(x, y) {
      return doc && doc.caretRangeFromPoint
        ? doc.caretRangeFromPoint(
            x - frame.getBoundingClientRect().left,
            y - frame.getBoundingClientRect().top,
          )
        : null;
    },
    createRange() {
      return doc.createRange();
    },
  };
  return api;
})();
