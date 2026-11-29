# Safe Studio final security and mobile update — verification

Verified 27 November 2026 against Studio commit `b287df14daf6e804921eeabe262ea0f2cab5694c`. This package contains the full editor, editable source, focused security tests, Qbix publication adapter, mobile starter, documentation, and current desktop/mobile starter and debugger screenshots.

## Results

All **207 targeted checks passed**, with no page errors in the browser reports.

| Check | Passed | Failed | Evidence |
| --- | ---: | ---: | --- |
| Reproducible build and shipped browser APIs | 3 | 0 | [Results](artifacts/BUNDLE-VERIFICATION.json) |
| Browser security boundary | 45 | 0 | [Results](artifacts/SECURITY-BOUNDARY-RESULTS.json) |
| Drag, resize, mobile drawers, formatting, and exported interactions | 7 | 0 | [Results](artifacts/PREVIEW-INTERACTION-RESULTS.json) |
| Independent SafeScript DOM policy checks | 4 | 0 | [Results](artifacts/DOM-POLICY-RESULTS.json) |
| Native allocation preflights, worker deadlines, and authenticated-resource regression | 32 | 0 | [Results](artifacts/FINAL-HARDENING-RESULTS.json) |
| Mobile starter, 320–430px sheets, actual editing/testing, and project download | 8 | 0 | [Results](artifacts/QUICK-START-RESULTS.json) |
| Responsive section controls, unequal columns, wrapping/scrolling, nested layouts, tables, persistence, and HTML export | 20 | 0 | [Results](artifacts/SECTION-LAYOUT-RESULTS.json) |
| Existing authoring suite, including all 98 templates, 41 layouts, and 75 tools | 41 | 0 | [Results](EXHAUSTIVE-TEST-RESULTS.json) |
| Real-event debugging, rewind, executable forks, edit-and-continue, mobile controls | 11 | 0 | [Results](artifacts/EXECUTION-EXPLORER-RESULTS.json) |
| PHP publication guard against real Qbix embed classes, including responsive settings | 36 | 0 | [Results](artifacts/QBIX-GUARD-RESULTS.json) |

The full engine run has **19 passing suites and two inherited failing suites**. Re-running the unchanged Studio baseline confirmed the same 7 compiler assertions and 28 battle assertions fail, with identical failure messages and no introduced failures in those suites. See the [comparison](artifacts/SECURITY-BASELINE-COMPARISON.json), [engine output](artifacts/engine-regressions/results.json), and [combined verification](artifacts/SECURITY-VERIFICATION.json). The engine command deliberately continues to exit nonzero for those suites.

The browser tests use Chromium `158.0.8127.0`, with web security enabled. They remove the serverless browser distribution's `disable-web-security`, mixed-content, and site-isolation relaxation flags. DOM tests use the locked jsdom dependency. PHP checks use PHP-WASM 8.3.36 and the unmodified Qbix embed classes/configuration from `f782c0ef12031e27e2283001188d50f1ebba1079`; the harness substitutes configuration/bootstrap scaffolding, not the sanitizer or expression parser.

## Changes verified

- The original shared-preview `onerror` reproduction cannot execute in either the editor or canvas, and a deliberately unsanitized insertion is blocked by the browser sandbox independently of sanitization.
- Inline script attributes, embedded documents, hostile SVG, unknown-wrapper descendants, dangerous URLs, CSS resource loads, prototype keys, forged editor attributes, and metadata injection are covered.
- Normal and recorded SafeScript mutations share the DOM policy. Account APIs and native tools require host grants; shared previews receive no such grants. A global Q framework does not implicitly enter handler scope.
- Native tool allowlists cannot be widened by project JSON, and options must pass a trusted validator. Resource restrictions replace both rendering-frame policies.
- Exported handlers run through SafeScript. Export CSP blocks native event attributes and non-nonced scripts, including a direct post-load injection probe. Exported mobile drawers preserve their event handlers.
- Dragging keeps handler mappings intact; resizing preserves dimensions; rich-text formatting uses the canvas selection. Desktop and mobile drawers stay in the isolated document.
- PHP validation rejects unsafe content before saving, requires handler validation, drops claimed top-level ownership fields, rejects native-tool collisions, and rechecks authorization immediately before the save callback.
- The reproduced `Array.from({length:200000})` and two-million-character `repeat` cases fail with `maxMemory:65536` in normal execution and the debugger. Additional fixtures cover extracted methods, `call`/`apply`/`bind`, length assignments/compound assignments, `Object.assign`, nested flattening, and exponential JSON expansion through shared references.
- String/JSON/regex operations use a fixed worker dispatcher. A real backtracking regex and a deliberately stuck test worker are terminated while editor timers keep running. Ordinary operations return correct values, missing worker support fails closed, and callback operations cannot silently fall back to the editor thread.
- An HTTP shared-preview fixture with an HttpOnly, SameSite Strict session cookie and an existing saved origin grant makes **zero authenticated probe requests**. The preview's CSP excludes the editor origin. Same-origin resources require explicit approval, and preview approval does not become a saved authoring grant.
- A first-time phone user can choose a starter, name a page, edit its headline with real keyboard input, run its SafeScript button, and download a project containing both edits and handlers. Starting again preserves the previous page. Sheets and touch targets are checked at 320, 360, 390, and 430 pixels, and the full authoring suite checks long-title/header containment.
- Section Properties now offers desktop column widths and independent Stack, Wrap, Keep desktop proportions, and Horizontal scroll settings, alongside the existing presentations. Tests verify 80/20 widths, percentage grids with gaps, full-width stacking, minimum-width wrapping, contained scrolling, reset, save/reload, nested-tool editing from the phone Properties sheet, native table structure and keyboard scrolling, and export/desktop parity. Tablet preview retains desktop columns; tabs and carousel no longer replace the desktop grid. Closed mobile sheets do not intercept canvas input. Optional handler maps in imported nested layouts default safely when entering their editor.
- Browser normalization and the PHP publication guard validate the responsive mode, column grammar, and bounded widths. New server checks preserve valid settings and reject mode/column injection and invalid widths. The shared responsive source drives canvas, nested tools, and exports; [the responsive guide](docs/responsive-layouts.md) documents exact behavior.

## Getting started

Open `safe-studio-standalone.html` on a computer, or serve it on a static web host and open its URL on a phone. Tap **Create in a minute →**, choose a starting point, and follow **Edit headline → Try the page → Download project**. See [the first-page guide](docs/getting-started.md) and [actual captures](docs/screenshots.md#first-page).

The mobile route is implemented and tested at phone-sized Chromium viewports; this package does not deploy a hosted URL. Mobile file viewers may preview a downloaded HTML file instead of running the editor.

## Reproduce

Use Node 24:

```sh
npm ci
npm run build
npm run test:build
npm run test:security
npm run test:interactions
npm run test:dom-policy
npm run test:hardening
npm run test:quick-start
npm run test:layouts
npm run test:editor
npm run test:explorer
npm run test:engine
```

For the PHP guard, obtain the pinned test-only Qbix reference, then run with PHP and its DOM extension:

```sh
node tests/fetch-qbix-reference.cjs
npm run test:qbix
```

The runner also supports `PHP_WASM=1` when `@php-wasm/node` 3.1.66 and its companion runtime packages are available. The tested Node invocation used `--experimental-wasm-stack-switching`. `QBIX_EMBED_REFERENCE` can select another real reference directory; keep track of its version when comparing results.

The held-pointer interaction checks send real browser mouse input and wait for the resulting DOM changes before mouse-up. This avoids a headless CDP acknowledgement hang in script-disabled iframes. Drawer animation completion is observed from the trusted parent before clicking. These workarounds are documented in the test source; they do not skip the interaction or its assertions.

## Review and deployment boundaries

The generated `index.html` and `safe-studio-standalone.html` are identical. The SafeScript browser mirrors are refreshed during the build; the worker imports its source entry explicitly so the browser-field resolver cannot rebundle an older distribution. Repeated builds produce identical bytes. The delivered patch includes both and applies against the stated Studio base. The ZIP includes all existing documentation/illustrations/screenshots plus the updated sources and verification. See [content security and host setup](docs/security.md) before enabling connected tools or publication.

The native preflights are conservative allocation estimates, capped at 64 MiB per execution and 16 MiB per operation, rather than a hard browser-process memory quota. Studio's 250 ms worker watchdog covers protected string/JSON/regex operations; the compiler, browser DOM operations, and trusted host callbacks are outside that watchdog. Protected native iterators and callbacks require adapters. Hosts using the standalone engine directly must install their own execution boundary; `SafeScript.run` does not automatically create Studio's worker.

This is not a claim that every possible attack has been excluded. The PHP route must still be connected to the host application's actual CSRF, authorization, ownership, and persistence logic. Cookie-bearing resource requests are possible after the reviewer explicitly approves an origin, so the host must keep state changes off GET endpoints and enforce CSRF independently. A live authenticated Qbix application, its native tools, physical mobile devices, Safari, and Firefox were outside this verification. SafeScript and trusted native host code remain part of the security boundary. Do not enable scripts in the canvas iframe.
