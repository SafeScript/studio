# Safe Studio v1.1 – Boldly Go: final overlay

Apply this ZIP over your existing **SafeScript/studio** working folder. Its files are directly at the archive root: `src/`, `tests/`, `tools/`, `docs/`, editor HTML and build files. It does not contain `.git`, `.gitmodules`, the `safescript/` submodule, dependencies or screenshots. No branch creation or submodule conversion is needed.

This overlay targets Studio main `732a6322a9a7ef0c93673e11e36b54692d72be13` with SafeScript pinned to `afdd83b130613aaa06ffb47c0d25c67f11f69a99`. Existing unpublished edits to the same files should be reviewed before overlaying them.

On your Mac:

```sh
cd /projects/safescript/studio
unzip -o "$HOME/Downloads/safe-studio-intelligent-import-overlay.zip" -d .
npm ci
npm run build
npm run test:build
npm run test:import
npm run test:server-adapter
```

You can also copy the **contents** of the extracted overlay folder into Studio. Do not put the extracted folder itself inside Studio. The included `index.html` and `safe-studio-standalone.html` are already built.

Open the editor and choose **Clone a Website**. Paste source or upload a capture bundle, analyze it, review the report, and explicitly replace the current page. Inspect desktop, tablet and phone previews. Select a nested block and choose **Edit layout contents** in Properties to edit its composition. Imported section visibility is also editable in Properties.

To capture actual server responses:

```sh
npm run capture:import -- https://example.com/page --output studio-captures.json
```

Upload that JSON into the import dialog. Desktop/tablet/mobile are requested independently with device user agents and viewport sizes. This developer command captures a single route. The in-app **Capture three devices** button requires a trusted host capture adapter; this ZIP does not install a public capture endpoint. See [the import guide](docs/intelligent-import.md) and [the Safe Server handoff](docs/HANDOFF-SafeServer-intelligent-import.md).

Without separate device source/captures, tablet and mobile are clearly labelled viewport simulations; server-side mobile differences remain unverified. Source scripts and backend behavior are not imported. Imported resources retain Studio's existing permission requirements.

Validation details are in `artifacts/INTELLIGENT-IMPORT-VERIFICATION.json`; tests use synthetic fixtures, including a real local HTTP server that varies its response by device. No claim of pixel-perfect reconstruction of arbitrary sites is made. The unchanged engine's previously documented legacy compiler/battle test failures are not resolved by this Studio feature.

The supplied Safe Server adapter is already applied. See `docs/SAFE-SERVER-ADAPTER.md` and `RELEASE-v1.1.md` before tagging. Do not apply the original adapter patch again. Run `npm run test:server-adapter` alongside the import checks.
