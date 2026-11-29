# Safe Studio embedded Qbix integration overlay

Unzip the contents into the Studio repository root. This is a new development overlay after v1.1.0; do not move the published v1.1.0 tag. Built editor files are included. Git metadata and the SafeScript submodule are excluded.

```sh
npm ci
npm run build
npm run test:build
npm run test:embedded
npm run test:server-adapter
npm run test:security
npm run test:import
```

`npm run test:qbix-app` additionally requires native PHP, or the PHP-WASM test runtime used by the existing Qbix guard suite. It tests the named provider contract with explicit stub app sessions, not a complete live Qbix installation.

Read docs/EMBEDDED-QBIX.md for protocol 1, integration example, privacy/isolation rules, Hebrews findings and the exact Server team work remaining. No Server callbacks, authenticated Qbix session, database or public HTTP endpoint is automatically installed by this overlay. Do not enable a capability until its server-side implementation is available and tested.

The earlier v1.1.0 static adapter remains available when embedded mode is not mounted. Embedded mode sends structured project definitions through the new callbacks and preserves unsupported components. Native Studio nested layouts remain editable independent of Qbix bindings.

Live Hebrews acceptance still needs the configured external Platform/plugins, isolated DB/services and the Server runtime/session bridge. Its front controller, routing and configuration have not been overwritten, copied into this overlay or replaced with static HTML.
