# Content security and trusted host integration

[← Safe Studio](../README.md)

Studio keeps standalone editing in JavaScript. Imported HTML does not need a PHP server. Browser sanitization, a script-disabled canvas, scoped SafeScript DOM access, and explicit host grants protect different parts of the workflow.

## Contents

- [What is protected](#what-is-protected)
- [How the canvas works](#how-the-canvas-works)
- [HTML, CSS, and URLs](#html-css-and-urls)
- [External resources](#external-resources)
- [Execution limits](#execution-limits)
- [Connect trusted Qbix tools](#connect-trusted-qbix-tools)
- [Validate publication on the server](#validate-publication-on-the-server)
- [HTML exports](#html-exports)
- [Verification and boundaries](#verification-and-boundaries)

## What is protected

| Input or operation | Enforcement |
| --- | --- |
| JSON imports, local restoration, and shared previews | Bounded JSON copying rejects prototype keys; content and metadata are normalized before use. Imports report removed unsafe markup. |
| Page content, custom templates, and tool previews | Bundled DOMPurify plus Studio's URL, CSS, identity, and tool-attribute rules. |
| Canvas and drag previews | Separate sandboxed documents; native scripts, forms, nested frames, and unapproved resources are blocked. |
| Normal and recorded SafeScript handlers | The same HTML policy and scoped DOM facades, including transactional mutations. |
| Native Qbix tools | Explicit host allowlist and a host option validator. Merely loading Q.js grants no tools. |
| Users and Streams APIs | Only the capabilities supplied by the trusted host. Shared previews receive neither account capabilities nor native tools. |
| Connected publication | A trusted validation-and-save callback; the included PHP adapter validates again before saving. |

## How the canvas works

The canvas uses `sandbox="allow-same-origin"` with **no `allow-scripts`**. Keeping parent DOM access lets Studio perform selection, formatting, drag/drop, and debugging through trusted listeners. The iframe's own scripts and inline HTML handlers cannot execute. A restrictive CSP independently sets `script-src 'none'`, blocks forms and nested documents, and limits resource loading.

This is a script-disabled document boundary. SafeScript runs in the trusted editor runtime with handles restricted to the canvas subtree; it does not receive the raw iframe document or the parent window. There is no cross-window message receiver accepting project commands.

Do not enable native scripts in these frames or combine `allow-scripts` with `allow-same-origin`. Native Qbix implementations are trusted host code, and this canvas boundary does not sandbox that code. See the [HTML sandbox specification](https://html.spec.whatwg.org/multipage/iframe-embed-object.html#attr-iframe-sandbox).

## HTML, CSS, and URLs

[src/studio-security.js](../src/studio-security.js) bundles [DOMPurify](https://github.com/cure53/DOMPurify) and adds Studio-specific rules. Scripts, native event attributes, embedded documents, foreign SVG content, SVG animation, document metadata, dangerous URL schemes, and attributes that impersonate editor or Qbix controls are removed. Safe inline styling, SVG drawings, content editing, and responsive layouts remain available.

CSS declarations are parsed by the browser. Resource-loading functions, CSS escapes, expressions, and declaration-breaking markup are discarded. Project class styles and fonts are installed in the canvas document. They cannot restyle the editor's panels. SafeScript style setters reject forbidden values before journaling them.

These rules align with Qbix's embed **security denials**, with deliberate differences for a visual authoring tool: Studio permits vetted inline styles and SVG. The browser repairs imports; the publication guard rejects unsafe inputs. The two sanitizers do not promise byte-identical output or identical support for all benign markup. Shared [attack fixtures](../tests/security/vectors.json) exercise both implementations.

The included SafeScript sanitizer also checks children before removing unknown wrappers. An additional host HTML hook cannot relax its built-in hard denials.

## External resources

Local raster assets work without a network connection. Network images, media, and fonts are blocked until their origin is allowed through **Review external resources**. This includes the editor's own HTTP(S) origin. Project JSON cannot supply grants.

Shared previews always start with an empty resource grant set, even when the authoring browser has saved grants or the host has supplied origins. A reviewer can approve an origin for the current preview; that decision is not saved as an authoring preference or transferred to another preview.

An origin grant permits resource requests to that origin, including any credentials the browser normally sends. A connected host can supply a narrower `resourceOrigins` list. Changing that list replaces the policies in the canvas and drag-preview documents. Permission changes are refused while an active or uncommitted debug session would lose its state.

CSS resource URLs are removed even when an origin is allowed. Use image/media elements, uploaded assets, and the font controls for supported resources. Canvas links do not navigate the editor.

Treat an origin grant as permission to contact every resource path on that origin. The browser may send session cookies, including HttpOnly cookies. The permission dialog flags same-origin approval. A host must enforce CSRF protection and keep GET endpoints free of state changes independently of Studio.

## Execution limits

Studio runs handlers through the resumable SafeScript interpreter. It yields to the browser every 500 interpreter operations, retaining the existing timeout and operation ceilings. Native allocation preflights now cover arrays, growing array indices/length, string expansion, and JSON serialization, including extracted static methods and `call`, `apply`, and `bind` aliases. Shared-reference JSON expansion and nested array flattening are counted before native allocation.

The native allocation budget is cumulative per execution, capped at 64 MiB, with a 16 MiB per-operation ceiling; a smaller `maxMemory` lowers both limits. `Array.from` and array-method receivers are limited to 100,000 elements; sorting is limited to 10,000. These are conservative estimates, not a browser process RSS limit or a guarantee against every resource exhaustion path.

Potentially expensive string, JSON, and regex operations run in a bundled worker with a 250 ms operation watchdog. A timeout terminates that worker; the next operation starts a fresh worker. Missing worker support or a host CSP that blocks blob workers fails closed. User source stays in the resumable interpreter; the worker accepts only a fixed native-operation protocol.

Protected operations cannot accept function callbacks or return native iterators without an explicit adapter. For example, use an explicit SafeScript loop instead of passing a callback to string replacement, and use `match` or `exec` instead of `matchAll` in Studio. Ordinary SafeScript array callbacks continue through the resumable interpreter. A host CSP must permit `worker-src blob:`; exported HTML includes that directive.

The standalone engine's `SafeScript.run` adds native allocation guards, but it does not automatically install Studio's browser worker executor. A custom host must supply its own execution boundary. Trusted host functions, DOM/browser internals, and the compiler itself remain outside the worker watchdog; apply resource isolation at the host boundary for adversarial workloads that require a hard memory/CPU sandbox.

## Connect trusted Qbix tools

The host configures integrations after Studio has loaded, outside project JSON. For example, this grants a native rating tool with bounded numeric options:

```js
StudioSecurity.configureHost({
  tools: ['Q/rating'],
  resourceOrigins: [location.origin],
  validateToolOptions(toolId, options) {
    if (toolId !== 'Q/rating') throw new Error('Tool is not allowed');
    const max = Number(options.max ?? 5);
    const value = Number(options.value ?? 0);
    if (!Number.isInteger(max) || max < 1 || max > 10
        || !Number.isFinite(value) || value < 0 || value > max) {
      throw new Error('Invalid rating options');
    }
    return {max, value};
  }
});
```

The validator must return normalized options synchronously, or throw. Select only fields the particular tool accepts. Returning every imported option defeats this application-specific check. The host must still load the normal Qbix bootstrap and enforce permissions on its services.

`capabilities` can explicitly supply the host's scoped `Users` and `Streams` APIs. Studio never copies the global account APIs automatically. Its SafeScript DOM context also disables the implicit global `Q` facade. Shared-preview sessions do not receive native tool or account grants, even if the editor is embedded in a connected application.

## Validate publication on the server

`SS.publishProject()` sends normalized JSON to the trusted `publish` callback in `StudioSecurity.configureHost(...)`. Without that callback, publication fails. The callback must resolve with `{saved: true}` only after the server has validated and saved the content. Browser validation does not authorize a server write.

The included integration files are intended to be wired into an application's existing authenticated route:

| File | Responsibility |
| --- | --- |
| [qbix-publish-handler.php](../integrations/qbix-publish-handler.php) | Requires POST, bounds the input, and calls the guard. |
| [QbixProjectGuard.php](../integrations/QbixProjectGuard.php) | Validates project structure, HTML, CSS, tool names, and handlers; checks authorization before validation and immediately before saving. |
| [validate-safescript.cjs](../integrations/validate-safescript.cjs) | Validates an array of handler sources through the included compiler; reads JSON from stdin. |

The host supplies the authorization, save, and SafeScript-validation callbacks. Authorization must verify the current user, CSRF token, and ownership of a server-resolved project ID. The save callback receives validated content, not a client-provided ownership or permission claim. Use a database transaction where the application's permissions can change concurrently with saving.

The guard uses the real `Q_Embed_Sanitizer` and expression validator already loaded by Qbix. It extracts and validates styles before the strict embed pass, then restores the validated declarations. It fails if the required classes or DOM extension are missing. Handler validation is mandatory for nonempty handlers. An HTTP route and application database cannot be configured by an imported project.

## HTML exports

Exports bundle the trusted runtimes and keep user handlers as escaped JSON passed to SafeScript. A fresh CSP nonce authorizes the generated bootstrap scripts; native HTML event attributes and non-nonced scripts remain blocked. Mobile tabs and drawers use trusted listeners, and drawer interactions retain their SafeScript handlers.

Exports preserve the author's approved resource origins. Network APIs, nested frames, plugin content, forms, and base-URL changes are blocked. The CSP includes `unsafe-eval` because the current SafeScript compiler creates JavaScript functions from validated code; it does not enable native HTML event attributes. This is a compiler/runtime trust boundary, not a general-purpose native JavaScript sandbox.

## Verification and boundaries

See [SECURITY-VERIFICATION.md](../SECURITY-VERIFICATION.md) for the exact results and reproduction commands, including the shared-preview reproduction, browser-enforced denial of unsanitized handlers, DOM policy tests, PHP publication checks, authoring interactions, and executable debugger forks.

The PHP integration is provided and tested against Qbix's real embed classes; it has not been installed in a live authenticated application. Browser verification uses Chromium and mobile-sized viewports. Physical devices, Safari, Firefox, native Qbix implementations, and the host's application-specific permissions still require deployment testing. The two inherited compiler/battle suites remain classified separately in the verification report.
