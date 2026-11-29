# Desktop columns and mobile arrangements

[← Safe Studio](../README.md)

A section keeps one set of blocks and one desktop layout. Its mobile arrangement controls how those same blocks fit a narrow screen. Changing the mobile setting preserves the desktop layout and content.

## Find the controls

Select the section on the canvas or through Outline. Open **Properties → Responsive layout**. On a phone, tap the bottom **Properties** tab; the controls live in its scrollable sheet. Inputs, selectors, and actions have touch targets at least 44px high.

**Desktop columns** inherits the selected layout when blank. To set an 80/20 layout, enter `4fr 1fr` or `80% 20%`. You can also use widths such as `280px 1fr`. Percentage-only grids share the available space after gaps, so an 80/20 split plus a gap stays inside the section.

## Choose a mobile arrangement

| Choice | Behavior below 768px | Additional control |
| --- | --- | --- |
| Stack | Every column fills its own row, in block order. | None. |
| Wrap when needed | Keep columns together while their minimum widths fit; move remaining columns to another row. Columns use desktop weights where possible and expand to fill each row. | Minimum column width: 180px by default, 120–1200px. |
| Keep desktop proportions | Keep the authored grid, including unequal ratios such as 80/20. Fixed pixel tracks keep their width; any overflow remains inside the section. | None. |
| Scroll horizontally | Keep the grid at a minimum width and allow sideways scrolling. | Minimum layout width: 720px by default, 320–2400px. |
| Accordion | Use the existing per-block accordion controls with one-at-a-time expansion. | Block mobile display and trigger label. |
| Tabs | Show a tab bar and one block at a time. | Labels come from block mobile labels, IDs, or roles. |
| Carousel | Show a horizontal, snapping row of blocks. | Swipe/scroll sideways. |

Tablet preview and exported viewports of 768px or wider retain the desktop layout. Ordinary phone sections default to **Stack**. Tabs and carousel apply to the phone presentation; returning to desktop shows the authored grid and its columns.

**Preview phone layout** switches the canvas preview. On a phone it also dismisses the Properties sheet so you can inspect the result. Reopen Properties to adjust it. **Use layout defaults** removes desktop/mobile overrides while retaining blocks, content, and handlers.

## Tables keep their structure

Tables retain their table element, headers, rows, and columns. A wide table scrolls inside its block, keeping the page itself within the viewport. The scroll region has a keyboard focus target and uses its table caption as its accessible name. Focus it and use Left/Right arrows to scroll, or swipe/scroll on a touch device.

Tables are not automatically converted into cards or stacked cells. Authored table widths remain available; naturally narrow tables need no scrollbar.

## Nested layouts, saving, and export

Open a reusable layout in its tool editor and select an internal section to find the same controls. Each internal section has independent settings. Use **Back to parent/page** to return; the composition retains the settings.

Browser saves, project JSON, shared previews, and standalone HTML exports carry the section settings. Editor and export use the same responsive policy. Widths and mobile mode values are validated during browser normalization and server publication.

Advanced custom CSS retains its usual CSS priority. Prefer the dedicated column controls for widths that should be shared across the responsive modes.

See [mobile editing](mobile.md), [project files](projects-and-bots.md), and the [verification report](../SECURITY-VERIFICATION.md). Automated verification uses Chromium at desktop and phone-sized widths; physical devices and other browser engines remain deployment checks.
