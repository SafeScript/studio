# Safe Server / Safe Studio integration handoff

29 November 2026. Continue from SafeServer-security-complete.zip delivered with this handoff. Preserve the shipped configuration loader, Cloudflare/CloudFront HTTPS fallbacks and earlier security controls.

## Delivered artifacts

- SafeServer-security-complete.zip: complete server, offline editor, locked Studio/SafeScript build sources, documentation, tests and PHP-built bin/safeserver.phar.
- SafeServer-studio-integration.patch: incremental server source/distribution patch against the previous CDN-fallback release (Library ZIP version 4). The PHAR binary is excluded from this patch. Local baseline snapshot commit: 3d8456f4eea5297d2a198f16ecb54e3c27ef7439; this is a packaging snapshot, not an upstream Server commit.
- SafeStudio-server-adapter.patch: small source patch for the separate Studio repository. The Server build automatically applies its copy in a temporary build directory. Do not apply it twice or dirty the pinned submodule before using the build tool.

ZIP bytes: 8037702
ZIP SHA-256: dadeb54bd8c368800fc61d0aff1325fe864f5016445ad62c9114d7dbf13a60f8
Bundled PHAR SHA-256: 8e7dc7d7fb8f68336f36ea10edbfb214da5cd7959fcc403a6eb350511e1f8016

## Repositories and build

Studio main commit: 732a6322a9a7ef0c93673e11e36b54692d72be13.
Its SafeScript submodule commit: afdd83b130613aaa06ffb47c0d25c67f11f69a99.
Server adds Studio as a real vendor/studio Git submodule. No remote push or new upstream branch was performed. Both upstream checkouts remain clean.

The hardened source is now published on GitHub and matched the previously verified release. The source lock records exact hashes; build tooling verifies them and the Git pins when Git metadata exists. The ZIP includes the locked sources without repository metadata. Its offline-source build was checked: rebuilt editor bytes are identical, and a PHP PHAR rebuild from that archive verified all 592 entries against that archive's sources/config/docs. PHAR container timestamps/signatures can differ between rebuilds; source payload parity is the invariant.

Use `git submodule update --init --recursive`, install the pinned Studio npm dependencies in vendor/studio, then `node tools/build-studio.cjs` and `php -d phar.readonly=0 build-phar.php`. For the ZIP source build, npm dependencies are only needed if rebuilding Studio; normal deployment needs neither Node nor Git. See docs/studio-integration.md for full instructions.

## Implemented workflow

Panel application/branch Design links open /Q/studio with server-resolved app, branch, project and live session context. Trunk is read-only. Projects have private immutable revisions, an atomic head, optimistic saves and recovery storage namespaced by app/runtime/project/user. Multiple projects have a chooser; invalid/incompatible sources fail without overwrite.

Create Studio project from this app explicitly selects static source pages and creates a new design branch based on the selected branch or trunk. This is a real fork of changed bytes and removals with fresh runtime identity; backend services and unselected pages remain. Normal branch database provisioning applies; source-branch DB data is not cloned.

Import pages appends selected pages to an existing project on that branch and does not create another branch. Add a Studio-managed page is a separate action. Save, exact-saved-revision preview, staged apply to selected branch outputs and an actual reviewed canonical-source merge are implemented. Visitors still load ordinary branch/app routes; authors load Studio on the control origin. Production publication remains the existing authorized review flow.

Durable conversion checkpoints bind actor/source runtime/destination/routes/idempotency key. Same-input retries resume; mismatched reuse is rejected; cancellation preserves the destination. Conversion is synchronous and bounded, so cancellation is between requests. Apply stages outputs and rolls back synchronous failures; machine failure mid-rename still requires retained backup recovery.

Security checks enforce interactive sessions, origins, CSRF, methods, branch visibility/edit rights, live revocation, author tiers, preset/user path denies, project/revision quotas, private source and physical-alias protection, trusted offline asset routing and app-PHAR collision rejection. Project JSON cannot supply host authority. The editor keeps its script-disabled canvas. Trusted Studio responses explicitly bypass Server runtime injection. Styles-only users can save style/layout changes in existing drafts; applying HTML requires markup permission.

## Important remaining work — not implemented

This is a working STATIC VISUAL integration, not the complete live application integration:

1. Capture dynamic PHP/Qbix routes through a bounded approved internal application adapter; no arbitrary URL fetching or credential forwarding.
2. Persist executable browser handlers only after a supported PHP/browser validation compatibility path and shared conformance tests exist. Current saves fail closed on executable handlers.
3. Add native/custom Qbix tools with validated tool metadata/options and separate application authentication. Imported HTML does not authorize tools.
4. Connect approved Browser/Server/Room actions through existing SafeScript grants, quotas, subjects and isolation; do not expose panel fetch to preview code.
5. Add connected live/test application preview, typed effects, exact-origin bridge and explicit data mode. Panel login must not impersonate Qbix users.
6. Move conversions to cancellable background jobs; current bounded synchronous checkpoints are resumable but do not interrupt an active request.
7. Add a durable multi-file apply transaction/recovery journal or atomic route-version switch; current staging handles synchronous failures but not machine failure mid-rename.
8. Complete interactive mobile presentations/nested custom renderers, history pruning UI, and live Safari/Qbix/database/kernel-isolation verification.

Static capture marks results partial, strips/reports scripts/forms/native activation and does not reconstruct arbitrary CSS or JS. Raster references and native tables survive supported imports; complex source markup may fall back to safe text and needs manual repair. Advanced interactive mobile modes are rejected at save. Application code existing only inside an app-PHAR needs an external writable checkout before branching/editing.

## Verification

907 integration/server assertions passed: source and final PHAR each passed 55 HTTP Studio checks, 25 real browser checks, 147 CDN proxy checks and 223 existing PHP security/configuration checks; plus 7 app-PHAR packaging/entry/collision checks. Source and binary were exercised with real static app checkouts, actual branch creation and actual authorized review acceptance. Branch-of-branch tests verify changed pages, removed files, preserved backend source and fresh runtime IDs. Browser clicks cover save, preview, existing-project imports and new branch imports at desktop/phone sizes. No external CDN calls or uncaught browser errors occurred in these fixtures.

Unmodified engine regression: 19 suites passed; test-battle.js and test-compiler.js still fail, matching the known baseline. Initial missing-test-dependency failures were resolved by installing pinned jsdom/esbuild and rerunning in an isolated copy. No engine code was modified to hide failures.

PHP: 8.4.28. Node: 24.22.3. Browser: Chromium 156.0.8078.108, headless Linux. Fixtures used workers=0, symlink CoW, synthetic authentication, and branch gateway isolation disabled. No physical iPhone/Safari, live authenticated Qbix, production Cloudflare, real DB migrations or kernel jail was tested for this integration. App-PHAR verification covers packaging/unified entry, not a writable bundled-app branch workflow.

See docs/release-verification/studio/REPORT.md, validation.json, phar-parity.json and suite logs inside the ZIP. Earlier release reports are historical; do not add their counts to this release's count or describe all engine suites as passing.

## Next work entry points

- src/Q/WebServer/Studio.php: context/semantic checks, revisions, static capture/imports, jobs, preview/apply/publication exception.
- src/Q/WebServer/Panel.php: navigation, reserved shell routing, registered Studio API roles/methods.
- src/Q/WebServer/Branch.php: source-branch overlay fork and reviewed private-source publication validation.
- src/Q/WebServer.php: private path/alias protection and explicit trusted Studio runtime-injection bypass.
- web/studio/host.html and host.js: create/import wizard, project selection, save/preview/apply/review, job resume/cancel.
- integrations/studio-server.patch: maintained editor storage/context/snapshot adapter; build changes here, never hand-edit generated editor.html.
- tools/build-studio.cjs and studio-source-lock.json: pinned source verification and reproducible staged build.
- tests/studio-http.py and studio-browser.cjs: actual integration fixtures, source and PHAR modes.

Deploy the full ZIP or apply the incremental patch to its stated base and rebuild the PHAR. Restart the actual running Server entrypoint. No production deployment was performed by this task.
