# Intelligent website import

Open **Clone a Website** from the editor menu or empty canvas. The dialog is titled **Import a website**.

1. Enter the original page URL so relative links and images resolve correctly.
2. Paste desktop HTML, optionally provide separate tablet and phone HTML, or upload an HTML file or capture JSON bundle.
3. Choose **Analyze and review**. Nothing changes in the current page yet.
4. Review the detected sections, shared sections, nested layouts, capture evidence and warnings.
5. Choose **Replace current page**, then inspect the desktop, tablet and phone previews.

On a phone, use Outline to select a section or block, then Properties. **Edit layout contents** opens a nested composition. Change its columns, spacing or blocks, and use **Back to parent/page** to return. Imported section visibility has individual desktop/tablet/mobile checkboxes. At least one device must remain selected through these controls.

## What is preserved

The importer measures CSS in a script-disabled, network-blocked analysis frame at 1440×1000, 820×1180 and 390×844. It reconstructs supported container hierarchies as native reusable nested layouts rather than flattening a page into short text fragments. It infers grid and flex column proportions, preserves safe typography, padding, gaps, borders, backgrounds and child placement, and retains semantic headings, links, image alternatives, lists, tables and header/footer content. Long text is not truncated.

Tables remain tables and use the existing horizontal scrolling behavior when necessary. Picture/srcset selection uses the analysis viewport for pasted source; browser captures use the actual selected image.

Identical section trees are shared only if the captures agree on their source section sequence. Changed content or layouts remain separate device variants. When section identities/order differ, the importer conservatively retains separate complete sequences. Source order is preserved per device. Shared edits affect every device listed on that section; edits to an independent variant affect that variant only. Checkboxes can explicitly change this scope.

## Actual server responses versus simulations

- **supplied-html** means separately pasted/uploaded source, not a verified browser rendering.
- **viewport-simulation** means desktop HTML measured at another width. This does **not** check whether the server sends different content to another device.
- **browser-capture** means a supplied capture reports a device user agent, matching viewport, rendered HTML and capture metadata. This is capture provenance information, not cryptographic proof of a remote page's history.

An ordinary browser cannot bypass CORS or reliably replace its User-Agent for arbitrary requests. Studio does not use an open CORS proxy or silently claim a URL was captured. The **Capture three devices** button becomes available only when the trusted host provides the capture adapter below.

For a general external server, use the included developer command:

```sh
npm ci
npm run capture:import -- https://example.com/page --output studio-captures.json
```

Upload `studio-captures.json` into the import dialog. The command creates fresh, independent browser contexts for desktop, iPad/tablet and iPhone/mobile identities. It follows rendering, waits briefly for network idle/fonts, captures computed styles and geometry, and exports the rendered DOM. External stylesheets can therefore be reconstructed without fetching them inside Studio's analysis sandbox. It captures a single route, not an entire app or authenticated session. It blocks private destinations by default. `--allow-private` is for explicitly trusted local development fixtures only.

## Safe Server / host adapter

Configure this alongside the host's existing publication/resource/tool settings; `configureHost` replaces the current configuration.

```js
StudioSecurity.configureHost({
    // Include your existing publish, capabilities, resourceOrigins, tools,
    // and validateToolOptions settings here as appropriate.
    captureImport: async ({ url, devices, signal }) => {
        const response = await fetch('/studio/capture', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Content-Type': 'application/json',
                // Add the application's normal CSRF header here.
            },
            body: JSON.stringify({ url, devices }),
            signal
        });
        if (!response.ok) throw new Error('Capture failed');
        return response.json();
    }
});
```

`captureImport` is an editor adapter, never a SafeScript handler capability. It receives three `{device,width,height}` requests and an AbortSignal. Return `{captures:[...]}` with one entry per device. Desktop is required as the fallback source. Studio rejects duplicate or unknown device entries. A missing tablet/phone capture is explicitly reported as simulated.

Each entry contains:

```json
{
  "device": "mobile",
  "url": "https://example.com/page",
  "viewport": { "width": 390, "height": 844 },
  "userAgent": "the actual browser user agent",
  "html": "<!doctype html>...rendered DOM...",
  "computed": {
    "": { "style": { "color": "rgb(0, 0, 0)" }, "rect": { "top": 0, "left": 0, "width": 390, "height": 844 } },
    "n1": { "style": {}, "rect": { "top": 0, "left": 0, "width": 390, "height": 80 } }
  }
}
```

The body uses the empty computed key; descendants carry `data-import-key="n1"` etc. Stable keys keep computed styles associated with the correct elements when scripts/unsafe elements are removed. Use `tools/capture-site.cjs` as the reference producer and `captureProperties` exported by `src/intelligent-import.js` for the supported CSS fields. Plain inline-CSS HTML also works without `computed`.

**A server capture endpoint is not installed by this Studio overlay.** Safe Server or another host must authorize the requested site/branch/routes and create a separate isolated capture worker. Keep authentication scoped to that authorized route, never copy Studio's account cookies to arbitrary destinations, and discard worker contexts afterward. Enforce network policy at the worker/container/proxy level, including DNS rebinding, redirects, private/metadata addresses and non-HTTP transports. Apply response-size, time, concurrency and download limits. The local CLI's HTTP request filtering is defense in depth and is not sufficient isolation for a public server capture service. Do not expose the CLI as an unrestricted HTTP proxy.

## Limits and review

This is a best-effort editable reconstruction, not pixel-perfect browser emulation. Exports use mobile below 768px, tablet from 768–1023px and desktop from 1024px; review intermediate widths as well as the sampled widths. Arbitrary source breakpoints are not copied as an unrestricted stylesheet.

Source scripts are not imported. Forms/backend actions, animation, canvas, embedded frames, pseudo-elements, sticky/absolute overlays and complex visual effects can require manual replacement. CSS URL backgrounds and external fonts are not automatically granted resource access. Local analysis does not load images to discover intrinsic sizes. Existing resource permissions remain in effect; approve appropriate origins through Studio before loading remote assets. Password/hidden fields are removed, and capture output clears other form values. Captured HTML can still contain private page content: handle bundles according to the source application's permissions.

Limits: 4 MiB HTML per capture, 12,000 elements per page, 12 native nested layout levels, and the existing 8 MiB normalized project limit. Import files are capped at 16 MiB. Excesses fail with a reviewable error rather than silently cutting content.

## Verification

```sh
npm run build
npm run test:build
npm run test:import
npm run test:layouts
npm run test:security
```

`test:import` includes real local HTTP server responses that vary by User-Agent, external CSS, source JavaScript rendering, three capture contexts, uploaded bundles, shared section reconciliation, source-order changes, picture selection, nested editing, mobile controls and standalone exports.
