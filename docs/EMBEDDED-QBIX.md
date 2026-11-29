# Embedded Studio / Qbix protocol 1

This overlay adds an upstream host lifecycle (`window.StudioEmbedded`) alongside standalone mode. It does not deploy Safe Server, install Qbix dependencies, provision a database, or grant application permissions.

## Host mount

Call `StudioEmbedded.mount(options)` after the built editor has loaded. The trusted host supplies:

```js
StudioEmbedded.mount({
 protocol: 1,
 context: {app:'Hebrews', runtime:'immutable-runtime-id', project:'home', author:'panel-author-id'},
 revision: 1,
 project: validatedProject,
 editableRegions: ['MainContent'],
 capabilities: {save:true, preview:true, apply:true, review:true, read:true,
   handlers:false, nativeTools:[], actions:false,
   rendererOrigins:['https://preview.example.com']},
 catalog: [{component:'hebrews/community-summary',componentVersion:1,
   propsSchema:{type:'object',properties:{showAvatar:{type:'boolean'}}},
   defaults:{showAvatar:true},providers:['hebrews/community-name']}],
 providers:[{id:'hebrews/community-name',readOnly:true,
   paramsSchema:{type:'object',properties:{}},
   resultSchema:{type:'object',properties:{communityName:{type:'string',maxLength:200}}}}],
 callbacks: {
   save: async ({project,expectedRevision,context,signal}) => saveThroughServer(project,expectedRevision,context,signal),
   preview: async ({revision,context,signal}) => openApprovedPreview(revision,context,signal),
   apply: async ({revision,context,signal}) => applyThroughServer(revision,context,signal),
   review: async ({revision,context,signal}) => requestReviewThroughServer(revision,context,signal),
   read: async ({provider,params,context,identityVersion,signal}) => readThroughApp(provider,params,context,identityVersion,signal),
   pageSelected: ({pageId,context}) => updateHostSelection(pageId,context)
 }
});
```

Function names on the right are integration callbacks supplied by the host, not shipped endpoints. Do not expose generic backend handlers, URLs, SQL, panel API keys or PHP classes. Capabilities are trusted host configuration, never project fields; server authorization remains mandatory.

Save must return `{saved:true,revision:<new integer>}`. `{saved:false,conflict:true}` preserves the draft and revision. Concurrent local edits remain unsaved after an acknowledgement for an earlier snapshot. Apply requires a clean saved draft and `{applied:true,revision:<exact requested revision>}`. Review requires that exact revision to have been applied. Callbacks are cancelled on scope changes and bounded to 30 seconds, with at most eight pending operations. Read requests are additionally bounded to 120/minute in the client; enforce independent server quotas.

Browser recovery keys include control origin, app, immutable runtime, project and author. Recovery never automatically replaces the server revision: call `recover()` for an explicit user choice. `dispose()` confirms discarding unsaved work and cancels pending operations. `mount()` replaces a scope after the same confirmation. Server revisions are authoritative. Do not reuse runtime IDs after branch recreation.

## Components and editable regions

Blocks store `hostComponent` records with `id`, `type:'host-component'`, `adapter:'qbix'`, registered `component`, positive `componentVersion`, typed `props`, and optional `{provider,params}` binding. No live provider response is stored in project JSON or recovery. Approved components appear in the toolbar palette, and selected components have property/provider controls. Unknown versions retain their full definitions and show unsupported placeholders, and block save/apply. Native Studio nested compositions remain separate reusable layouts; they do not require a Qbix provider.

Schema subset: object properties/required keys, arrays with maxItems, string/maxLength, boolean, finite number/integer with minimum/maximum, enum. Unknown properties are rejected. No executable schema validators come from projects. Supply defaults for required properties. `editableRegions` names section custom IDs; sections outside that set are protected by snapshot comparison before save/apply. Treat UI restrictions as advisory and perform the same checks against server-owned region bindings.

Standalone project export preserves component definitions. Static HTML export refuses structured dynamic components rather than losing them. The old PHP `QbixProjectGuard` now rejects hostComponent records: the Server team must implement the negotiated component-schema validator before accepting them. Do not bypass this rejection to get a save working.

## Identity, reads and renderer

The panel author is displayed separately from the app user. The trusted app/session adapter calls `setIdentity({mode:'anonymous'|'authenticated'|'sample',label,version})`. This record is status/correlation data, not an authentication credential. The server must resolve the real app user on every read and validate app/runtime audience, permissions, field policy and revocation. `setIdentity(null)` aborts reads and removes the connected frame, clearing displayed private data. Version changes also dispose the old frame. No live payload belongs in exports, recovery, logs or share URLs.

`read(record)` accepts only registered providers for the registered component, validates parameters and the response schema, and limits response data to 64 KiB. The returned data is transient. The initial reference renderer displays safe text/JSON rather than activating arbitrary Qbix scripts.

A preview callback can return `{renderer:{url,origin,readOnly:true},identity:{...}}`. Alternatively call `connectRenderer` and then `setIdentity` from the trusted host. A distinct exact HTTPS renderer origin must be host-allowlisted; the design canvas stays script-disabled. `readOnly:true` is the host's assertion that this is an approved read-only renderer, not a browser guarantee that arbitrary app scripts cannot perform writes. Enforce renderer/network policy and register reviewed read-only components. Do not load arbitrary app tools there.

Serve `integrations/connected-renderer.html` on the approved renderer origin, injecting `window.STUDIO_CONTROL_ORIGIN` with the exact control origin through trusted server configuration before its script. Studio sends protocol, nonce, runtime and component definitions after iframe load. Both sides check exact origin/source; renderer requests may read a saved component ID only. Responses are bounded/schema-checked. There is no renderer-to-management save/apply/review/action dispatch. Nonces correlate the channel; they never authorize backend requests.

For cookie restrictions, the host should offer a top-level **Sign in to application** link to the app's normal login, then refresh its verified identity. This package does not invent an OAuth/ticket protocol or copy panel credentials into Qbix. An actual app-session exchange requires the Server/app adapter.

## Actions

Disabled by default. A host may supply `capabilities.actions:true`, registered `actions:[{id,paramsSchema,defaults}]` and a trusted `callbacks.action`. Registered actions receive bounded parameters, app identity version, scope and a fresh idempotency key. The UI requires confirmation that the external effect cannot be rewound. There is no action route in renderer messages or debugger replay. Server-side app authorization, CSRF where applicable, effect-specific confirmations, idempotency storage, auditing and production-service separation are required.

## Hebrews findings and adapter

The supplied app's real `web/index.php` includes `Q.inc.php` and calls `Q_WebController::execute()`. `Hebrews/home/response/content` resolves `Users::loggedInUser()`. Welcome/dashboard handlers depend on community context and external Users/Streams implementations. Its greeting tool escapes its option with `Q_Html::text`.

`integrations/QbixAppAdapter.php` supplies named read dispatch inside an already bootstrapped app. The trusted runtime resolver is called on every read; the helper checks Q::app, runtime audience and the actual Users::loggedInUser(), invokes provider-specific authorization and parameter validation, and filters/bounds the output. It is not a public HTTP route. `hebrews-adapter.example.php` registers the existing Users::communityName() as a named read model with a caller-supplied community permission callback. Wire it through an approved Qbix handler with normal session/CSRF/origin policy. No existing app front controller, route or config file is overwritten.

The archive's configured Platform path is absent in this workspace. Real authenticated Hebrews/Users/Streams/database, logout/role revocation, actual branch rendering and production review have NOT been run. The original app/config/history is not included in this overlay. The app helper still requires integration with the Server's authoritative runtime resolver and a complete Qbix installation.

## Server team handoff / remaining acceptance

1. Pin this new Studio source and regenerate source locks/offline assets; do not reapply the old HTML patch.
2. Wire mount/save/apply/review callbacks to immutable revisions and existing authorization. Negotiate protocol 1 and enable only tested capabilities.
3. Extend the server project schema and register approved component/region/output bindings. Preserve PHP routing; publish definitions through registered templates/renderers, never a replacement static index.
4. Implement app-session establishment, top-level login fallback and permission-checked provider routes using real app users. Keep panel and app identities separate.
5. Provision the full Hebrews Platform/plugins plus isolated database/services and run the live acceptance matrix from the supplied handoff.
6. Test and authorize external actions separately. Do not claim read-only safety from GET, an iframe flag, or SafeScript alone.

`npm run test:embedded` covers lifecycle, conflicts, in-flight edits, scope cancellation, schemas, unsupported round-trip, data persistence boundaries, recovery, phone controls and a routed cross-origin renderer fixture. These are synthetic browser fixtures, not a live authenticated Qbix deployment. Existing engine baseline caveats remain unchanged.
