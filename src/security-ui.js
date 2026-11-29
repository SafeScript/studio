/* Trusted author controls for external resource grants. Imported HTML cannot grant access. */
(function () {
  function origins() {
    const found = new Set();
    function visit(v) {
      if (typeof v === "string") {
        if (/^https?:\/\//i.test(v)) {
          try {
            found.add(new URL(v).origin);
          } catch (_) {}
        }
        if (v.includes("<")) {
          const t = document.createElement("template");
          t.innerHTML = StudioSecurity.html(v);
          for (const e of t.content.querySelectorAll("[src],[poster]"))
            for (const k of ["src", "poster"]) {
              try {
                const u = new URL(e.getAttribute(k));
                if (["http:", "https:"].includes(u.protocol))
                  found.add(u.origin);
              } catch (_) {}
            }
        }
      } else if (v && typeof v === "object") Object.values(v).forEach(visit);
    }
    visit(state.page);
    return [...found].filter((o) => !StudioSecurity.resourceAllowed(o));
  }
  function open() {
    const body = document.getElementById("manage-dlg-body");
    body.replaceChildren();
    const title = document.createElement("h2");
    title.textContent = "External resources";
    const copy = document.createElement("p");
    copy.textContent =
      "These origins supply images, media, or fonts referenced by this page. Allow an origin only if you trust it to receive resource requests from the preview. Allowing an origin reloads the canvas and clears execution history.";
    body.append(title, copy);
    for (const origin of origins()) {
      const row = document.createElement("div");
      row.style.cssText =
        "display:flex;align-items:center;gap:12px;margin:12px 0";
      const label = document.createElement("span");
      label.textContent = origin;
      if (origin === location.origin)
        label.textContent += " · May send your session cookies";
      label.style.cssText = "flex:1;overflow-wrap:anywhere";
      const allow = document.createElement("button");
      allow.className = "btn-primary";
      allow.textContent = "Allow origin";
      allow.addEventListener("click", () => {
        try {
          if (
            state.debugSession &&
            (["paused", "running"].includes(state.debugSession.state) ||
              state.debugSession.journal.entries().length > 0)
          )
            throw new Error(
              "Commit/discard and stop the current debug session before changing resource permissions",
            );
          StudioSecurity.allowResourceOrigin(origin);
          StudioCanvas.reset();
          renderAll();
          loadImportedFonts();
          applyClassStyles();
          open();
        } catch (e) {
          showToast(e.message, "err");
        }
      });
      row.append(label, allow);
      body.append(row);
    }
    const close = document.createElement("button");
    close.className = "btn-secondary";
    close.textContent = "Close";
    close.addEventListener("click", () => SS.closeManageDlg());
    body.append(close);
    document.getElementById("manage-dlg").classList.add("open");
  }
  function refresh() {
    let status = document.getElementById("ss-resource-status");
    if (!status) {
      status = document.createElement("div");
      status.id = "ss-resource-status";
      status.style.cssText = "padding:6px 10px;font-size:12px";
      document.getElementById("ss-runtime-status").after(status);
    }
    const pending = origins();
    status.replaceChildren();
    status.hidden = !pending.length;
    if (pending.length) {
      const button = document.createElement("button");
      button.className = "btn-sm";
      button.textContent = "Review external resources (" + pending.length + ")";
      button.addEventListener("click", open);
      status.append(button);
    }
  }
  window.StudioSecurityUI = { refresh, open };
  refresh();
})();
