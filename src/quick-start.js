/* First useful page in two taps, without replacing existing work. */
(function () {
  let choice = "personal",
    returnFocus = null;
  const presets = [
    {
      id: "personal",
      icon: "↗",
      name: "Personal page",
      copy: "Introduce yourself, show your work, and invite people to connect.",
      title: "My personal page",
    },
    {
      id: "business",
      icon: "✦",
      name: "Small business",
      copy: "Present an offer, explain the benefits, and add a clear next step.",
      title: "My business",
    },
    {
      id: "interactive",
      icon: "▶",
      name: "Interactive demo",
      copy: "A working button you can change, test, and debug.",
      title: "My interactive page",
    },
  ];
  const style = document.createElement("style");
  style.textContent = `
  #ss-quick-start{position:fixed;inset:0;z-index:850;background:#050918b8;display:none;align-items:center;justify-content:center;padding:20px}
  #ss-quick-start.open{display:flex}.ss-start-card{background:var(--theme-bg-2);color:var(--theme-fg);border:1px solid var(--theme-border);border-radius:20px;width:min(680px,100%);max-height:90dvh;overflow:auto;padding:24px;box-shadow:0 24px 100px #0006}
  .ss-start-heading{display:flex;align-items:flex-start;gap:12px}.ss-start-heading h2{font-size:26px;line-height:1.2;margin:0 0 8px}.ss-start-heading p{font-size:14px;line-height:1.5;color:var(--theme-fg-2);margin:0 0 18px}.ss-start-close{margin-left:auto;flex:0 0 auto;width:44px;height:44px;background:var(--theme-bg-3);color:var(--theme-fg);border:1px solid var(--theme-border);border-radius:10px;font-size:22px;cursor:pointer}
  .ss-start-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:0 0 18px}.ss-start-option{min-width:0;text-align:left;border:1px solid var(--theme-border);border-radius:12px;background:var(--theme-bg-1);color:var(--theme-fg);padding:16px;cursor:pointer}.ss-start-option[aria-pressed=true]{outline:2px solid var(--theme-brand);border-color:transparent;background:var(--theme-brand-bg)}.ss-start-icon{font-size:28px;color:var(--theme-brand);display:block;margin-bottom:12px}.ss-start-option strong{display:block;font-size:14px;margin-bottom:6px}.ss-start-option small{display:block;font-size:12px;line-height:1.5;color:var(--theme-fg-2)}
  .ss-start-label{display:block;font-size:13px;margin-bottom:7px;font-weight:600}#ss-start-name{width:100%;min-height:48px;font-size:16px;border:1px solid var(--theme-border);border-radius:9px;padding:10px 12px;background:var(--theme-bg-1);color:var(--theme-fg);box-sizing:border-box}.ss-start-submit{margin-top:16px;width:100%;min-height:48px;font-size:15px;border-radius:10px}.ss-start-note{text-align:center;font-size:12px;line-height:1.5;color:var(--theme-fg-3);margin:12px 0 0}
  #ss-start-guide{margin:12px 24px;padding:14px 16px;border:1px solid var(--theme-brand);border-radius:12px;background:var(--theme-bg-2);color:var(--theme-fg)}#ss-start-guide[hidden]{display:none}#ss-start-guide summary{font-size:14px;font-weight:600;cursor:pointer}#ss-start-guide p{font-size:12px;color:var(--theme-fg-2);line-height:1.5;margin:8px 0}.ss-start-steps{display:flex;flex-wrap:wrap;gap:8px}.ss-start-steps button{min-height:44px;padding:8px 12px;font-size:12px}.ss-start-steps .ss-start-done{margin-left:auto}
  @media(max-width:768px){#ss-quick-start{align-items:flex-end;padding:8px 8px calc(8px + env(safe-area-inset-bottom))}.ss-start-card{padding:20px 16px;border-radius:20px 20px 12px 12px;max-height:calc(100dvh - 20px)}.ss-start-heading h2{font-size:23px}.ss-start-options{grid-template-columns:1fr;gap:8px}.ss-start-option{display:grid;grid-template-columns:36px minmax(0,1fr);column-gap:10px;min-height:78px;padding:12px}.ss-start-icon{grid-row:1 / 3;margin:0;align-self:center}.ss-start-option strong{margin:0 0 3px}.ss-start-option small{line-height:1.35}#ss-start-guide{margin:10px 12px}.ss-start-steps{display:grid;grid-template-columns:1fr 1fr}.ss-start-steps .ss-start-done{margin:0}}
  `;
  document.head.append(style);
  const dialog = document.createElement("div");
  dialog.id = "ss-quick-start";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-labelledby", "ss-start-title");
  dialog.innerHTML =
    '<form class="ss-start-card"><div class="ss-start-heading"><div><h2 id="ss-start-title">What would you like to make?</h2><p>Pick a starting point. Everything stays editable.</p></div><button type="button" class="ss-start-close" aria-label="Close quick start">×</button></div><div class="ss-start-options">' +
    presets
      .map(
        (p) =>
          '<button type="button" class="ss-start-option" data-starter="' +
          p.id +
          '" aria-pressed="' +
          (p.id === choice) +
          '"><span class="ss-start-icon" aria-hidden="true">' +
          p.icon +
          "</span><strong>" +
          p.name +
          "</strong><small>" +
          p.copy +
          "</small></button>",
      )
      .join("") +
    '</div><label class="ss-start-label" for="ss-start-name">Page name</label><input id="ss-start-name" maxlength="100" autocomplete="off" value="My personal page"><button class="btn-primary ss-start-submit" type="submit">Create my page →</button><p class="ss-start-note">No account or backend needed. Export a copy whenever you like.</p></form>';
  document.body.append(dialog);
  const guide = document.createElement("details");
  guide.id = "ss-start-guide";
  guide.hidden = true;
  guide.open = true;
  guide.innerHTML =
    '<summary>Your page is ready. Make it yours.</summary><p>Edit the headline, try the button, then keep a portable copy.</p><div class="ss-start-steps"><button class="btn-primary" data-start-action="edit">1 · Edit headline</button><button class="btn-sm" data-start-action="test">2 · Try the page</button><button class="btn-sm" data-start-action="save">3 · Download project</button><button class="btn-sm ss-start-done" data-start-action="done">Got it</button></div>';
  document.getElementById("ss-runtime-status").after(guide);
  function close() {
    dialog.classList.remove("open");
    if (returnFocus && returnFocus.isConnected) returnFocus.focus();
  }
  SS.openQuickStart = function () {
    returnFocus = document.activeElement;
    choice = "personal";
    dialog
      .querySelectorAll("[data-starter]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", b.dataset.starter === choice),
      );
    dialog.querySelector("input").value = presets[0].title;
    dialog.classList.add("open");
    dialog.querySelector("[data-starter]").focus();
  };
  dialog.querySelector(".ss-start-close").addEventListener("click", close);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
    const card = event.target.closest("[data-starter]");
    if (!card) return;
    const input = dialog.querySelector("input"),
      old = presets.find((p) => p.id === choice);
    choice = card.dataset.starter;
    if (input.value === old.title)
      input.value = presets.find((p) => p.id === choice).title;
    dialog
      .querySelectorAll("[data-starter]")
      .forEach((b) =>
        b.setAttribute("aria-pressed", b.dataset.starter === choice),
      );
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
    if (event.key === "Tab") {
      const controls = [...dialog.querySelectorAll("button,input")],
        first = controls[0],
        last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  dialog.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    const title = dialog.querySelector("input").value.trim() || "My first page";
    close();
    ensureProject();
    if (state.editingToolId) exitToPage();
    if (state.page.sections.length || state._sharedPreview) {
      if (state._sharedPreview) {
        showToast(
          "Import a project copy before editing a shared preview.",
          "err",
        );
        return;
      }
      SS.addProjectPage();
    }
    const heading = StudioSecurity.text(title),
      business = choice === "business",
      interactive = choice === "interactive";
    state.page.title = title;
    state.page.theme = { palette: "indigo", bg: "light", font: "Inter" };
    state.page.sections = [
      {
        layoutKey: "hero-centered",
        customId: "Welcome",
        blocks: [
          {
            role: "heading",
            tool: "Streams/html",
            customId: "Headline",
            content:
              '<h1 contenteditable="false" style="font-size:clamp(30px,6vw,56px);line-height:1.12;margin:8px 0">' +
              heading +
              "</h1>",
          },
          {
            role: "text",
            tool: "Streams/html",
            content:
              '<p contenteditable="false" style="font-size:18px;line-height:1.6;max-width:600px;margin:12px auto">' +
              (business
                ? "Good ideas deserve a great place on the web. Discover what we can build together."
                : interactive
                  ? "A page can do more than look good. Try the button below, then change how it works."
                  : "A little about me, the things I make, and what I am exploring next.") +
              "</p>",
          },
          {
            role: "action",
            tool: "Streams/html",
            customId: "Action",
            content:
              '<button class="starter-action" style="background:#4f46e5;color:#fff;border:0;border-radius:12px;padding:16px 24px;font-size:16px;cursor:pointer">' +
              (interactive
                ? "Say hello →"
                : business
                  ? "Let’s work together →"
                  : "Get in touch →") +
              "</button>",
          },
        ],
      },
      {
        layoutKey: "text-2col",
        customId: "About",
        blocks: [
          {
            role: "text",
            tool: "Streams/html",
            content:
              '<h2 contenteditable="false">' +
              (business ? "What we do" : "What I am working on") +
              '</h2><p contenteditable="false">Use this space to share your story. Select this block to change its content, style, and layout.</p>',
          },
          {
            role: "text",
            tool: "Streams/html",
            content:
              '<h2 contenteditable="false">Made to be yours</h2><p contenteditable="false">Add a photo, pick a color palette, or build another section. Your project travels as a small JSON file.</p>',
          },
        ],
      },
    ];
    state.handlers = {
      "0:2:onClick":
        'context.block.querySelector("button").textContent = "Hello! Your page is working ✓";',
    };
    state.sel = null;
    state.editing = null;
    state._swapSource = null;
    SS.setMode("editing");
    renderAll();
    save();
    renderProjectTabs();
    guide.hidden = false;
    guide.open = true;
    document.getElementById("canvas").scrollTop = 0;
    showToast("Your page is ready. Start with the headline.", "ok");
  });
  guide.addEventListener("click", (event) => {
    const button = event.target.closest("[data-start-action]");
    if (!button) return;
    const action = button.dataset.startAction;
    if (action === "done") {
      guide.hidden = true;
      return;
    }
    if (action === "save") {
      SS.exportProject();
      return;
    }
    if (action === "test") {
      if (state.editing) stopEdit();
      const record = document.getElementById("ss-record-events");
      if (record) record.checked = false;
      SS.setMode("testing");
      guide.open = false;
      StudioDocument.getElementById("block-0-2")?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
      showToast("Test mode — tap the page’s button.", "info");
      return;
    }
    SS.setMode("editing");
    SS.selectBlock(0, 0);
    startEdit(null, 0, 0);
    const heading =
      StudioDocument.getElementById("block-0-0")?.querySelector("h1");
    if (heading) {
      heading.focus();
      const range = StudioCanvas.document.createRange();
      range.selectNodeContents(heading);
      const selection = StudioCanvas.selection();
      selection.removeAllRanges();
      selection.addRange(range);
      showToast("Edit the headline, then tap Try the page.", "info");
    }
    guide.open = false;
  });
})();
