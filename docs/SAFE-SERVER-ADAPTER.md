# Safe Server adapter in Studio v1.1

The changes from the supplied `SafeStudio-server-adapter.patch` are already applied to `src/editor-shell.html` and both built editor entry points. Do not apply that patch again to this release.

## Scope and browser recovery

The trusted host injects `window.__STUDIO_SCOPE__` at the `/* SERVER_CONTEXT */` marker before Studio initializes. It must be a string identifying the app/runtime/project/user storage scope. Without a scope, standalone editing continues to use the existing browser keys.

`StudioHostStorage.getItem/setItem/removeItem` namespaces Studio's page, handlers, project and recovery records. The scope is fixed at initialization. A host must create a new editor context when switching to a different scope. Storage access is lazy: browsers that deny local storage still open the editor, and saving reports failure rather than claiming success.

This is draft separation, not an authorization boundary against other same-origin trusted code. The host still enforces sessions, scope ownership, branch rights and CSRF. Source HTML and SafeScript receive no access to this adapter or to the host's credentials.

## Host-facing functions

- `window.loadServerProject(project)` validates the project, unwinds a previous nested edit session, loads the project and closes handler panes on desktop/phone. Invalid projects fail before replacing the draft.
- `window.getServerProjectSnapshot()` returns a cloned static snapshot with resolved authored desktop columns and HTML block content. It does not rewrite the live editor model.
- `window.getServerActivePageId()` returns the current project's selected page ID.

Native tool options and used custom/nested tools are explicitly rejected by the static snapshot adapter. The complete intelligent-import model and its standalone export remain available. These projects require the connected tool/rendering adapter before they can be saved through the current static Server path; they are not silently flattened or published.

Executable browser handlers remain subject to the Server's existing fail-closed save checks. Installing this Studio overlay does not implement live authenticated Qbix, dynamic PHP capture, connected actions or the isolated server capture worker. The original handoff's server verification numbers are historical server evidence, not additional checks run in this Studio release.

## Updating the separate Safe Server checkout

The supplied Server release pins Studio at `732a6322a9a7ef0c93673e11e36b54692d72be13` and applies its own adapter patch in a temporary build tree. After committing this Studio release, the Server maintainer must deliberately update its Studio pin/source lock and stop reapplying the old adapter patch to already adapted source. Rebuild through the Server's normal locked build process and rerun its integration suites. Simply overlaying this ZIP onto a standalone Studio checkout does not update an existing Server deployment.

See [the supplied handoff](HANDOFF-SafeServer-Studio.md) for Server workflow and outstanding work, and [the capture handoff](HANDOFF-SafeServer-intelligent-import.md) for wiring the new three-device capture API.

## Verification

`npm run test:server-adapter` exercises scope separation, recovery, standalone keys, scoped deletion, static snapshots, native/custom rejection, intelligent-import compatibility, invalid loads, nested-editor cleanup, phone layout and disabled browser storage.
