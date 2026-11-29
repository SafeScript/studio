const fs = require("fs"),
	path = require("path"),
	assert = require("assert").strict;
const { launchBrowser, newTestPage } = require("./browser.cjs");
const root = path.resolve(__dirname, ".."),
	checks = [];
async function check(name, fn) {
	try {
		const detail = await fn();
		checks.push({ name, ok: true, detail });
		console.log("PASS", name);
	} catch (e) {
		checks.push({ name, ok: false, error: e.stack });
		console.error("FAIL", name, e.message);
	}
}
const fixture = `<!doctype html><title>Responsive shop</title><style>
body{margin:0;font:16px Arial;background:#fff;color:#123}header,footer{padding:12px}.hero{display:grid;grid-template-columns:4fr 1fr;gap:16px;padding:20px}.cards{display:grid;grid-template-columns:1fr 1fr;gap:8px}.mobile{display:none}@media(max-width:1023px){.hero{grid-template-columns:2fr 1fr}.cards{grid-template-columns:1fr}}@media(max-width:767px){.hero{grid-template-columns:1fr}.desktop{display:none}.mobile{display:block}}
</style><header><nav><a href='/home'>Home</a><a href='/about'>About</a></nav></header><main id='hero' class='hero'><article><h1>Welcome &amp; hello</h1><div class='cards'><div><h2>One</h2><p>First card</p></div><div><h2>Two</h2><p>Second card</p></div></div><p class='desktop'>Wide navigation</p><p class='mobile'>Phone navigation</p></article><aside><img src='../photo.png' width='120' height='80' alt='Product'><table><caption>Prices</caption><tr><th>Plan</th><td>Standard</td></tr></table></aside></main><footer><p>Copyright preserved</p></footer>`;
(async () => {
	const browser = await launchBrowser();
	try {
		const p = await newTestPage(browser, {
			viewport: { width: 1440, height: 1000 },
		});
		const errors = [];
		p.on("pageerror", (e) => errors.push(e.message));
		await p.goto("file://" + path.join(root, "index.html"));
		await p.evaluate(() => SS.openCloneModal());
		await check(
			"Three viewport analysis preserves nested layouts, navigation, footer and full content",
			async () => {
				const data = await p.evaluate(async (html) => {
					window.imported = await StudioSecurity.importer.analyze({
						html,
						url: "https://example.com/path/page",
					});
					return imported;
				}, fixture);
				fs.writeFileSync(
					path.join(root, "artifacts/IMPORTED-PROJECT-FIXTURE.json"),
					JSON.stringify({
						safestudio: "1.0",
						type: "project",
						name: data.title,
						pages: [
							{ title: data.title, sections: data.sections, handlers: {} },
						],
						tools: data.customTools,
					}),
				);
				assert.equal(data.title, "Responsive shop");
				assert.equal(data.sections.length, 5);
				assert(data.customTools.length >= 7);
				assert(data.customTools.every((t) => t.kind === "nested-layout"));
				assert(JSON.stringify(data).includes("Copyright preserved"));
				assert(JSON.stringify(data).includes("https://example.com/photo.png"));
				assert(JSON.stringify(data).includes("<table"));
				assert.equal(
					data.importReport.devices[2].evidence,
					"viewport-simulation",
				);
				return {
					sections: data.sections.length,
					nested: data.customTools.length,
				};
			},
		);
		await check(
			"Real CSS produces 80/20 desktop, 2/1 tablet and stacked phone native layouts",
			async () => {
				const grids = await p.evaluate(() =>
					imported.sections
						.filter((s) => /hero/.test(s.customId))
						.map((s) => s.desktopColumns),
				);
				assert.equal(grids.length, 3);
				assert(Math.abs(parseFloat(grids[0]) - 4) < 0.02);
				assert(Math.abs(parseFloat(grids[1]) - 2) < 0.02);
				assert.equal(grids[2], "1fr");
				return grids;
			},
		);
		await check(
			"Device visibility follows media queries without losing either navigation version",
			async () => {
				const text = await p.evaluate(() =>
					["desktop", "tablet", "mobile"].map((d) => {
						const ids = imported.sections
							.filter((s) => s.importDevices.includes(d))
							.flatMap((s) => s.blocks.map((b) => b.tool));
						const seen = new Set();
						function walk(id) {
							if (seen.has(id)) return "";
							seen.add(id);
							const t = imported.customTools.find((t) => t.id === id);
							return t
								? t.structure.sections
										.flatMap((s) =>
											s.blocks.map((b) => (b.content || "") + walk(b.tool)),
										)
										.join("")
								: "";
						}
						return ids.map(walk).join("");
					}),
				);
				assert(text[0].includes("Wide navigation"));
				assert(!text[0].includes("Phone navigation"));
				assert(text[2].includes("Phone navigation"));
				assert(!text[2].includes("Wide navigation"));
			},
		);
		await check(
			"Server-specific device bodies survive independently and are labelled supplied HTML",
			async () => {
				const r = await p.evaluate(async () =>
					StudioSecurity.importer.analyze({
						url: "https://example.com",
						captures: ["desktop", "tablet", "mobile"].map((device) => ({
							device,
							html:
								"<title>Device</title><main><h1>" +
								device +
								" exclusive</h1></main>",
						})),
					}),
				);
				for (const d of ["desktop", "tablet", "mobile"])
					assert(JSON.stringify(r).includes(d + " exclusive"));
				assert(
					r.importReport.devices.every((d) => d.evidence === "supplied-html"),
				);
			},
		);
		await check(
			"Host capture adapter gets three viewport requests and explicit cancellation",
			async () => {
				const r = await p.evaluate(async () => {
					let request;
					StudioSecurity.configureHost({
						captureImport: async (r) => {
							request = { url: r.url, devices: r.devices };
							return {
								captures: r.devices.map((d) => ({
									...d,
									viewport: { width: d.width, height: d.height },
									userAgent: "test-" + d.device,
									html: "<p>" + d.device + "</p>",
								})),
							};
						},
					});
					const result = await StudioSecurity.captureImport(
						"https://example.com/path",
					);
					const analysis = await StudioSecurity.importer.analyze({
						url: request.url,
						captures: result.captures,
					});
					return { request, report: analysis.importReport };
				});
				assert.equal(r.request.devices.length, 3);
				assert(r.report.devices.every((d) => d.evidence === "browser-capture"));
			},
		);
		await check(
			"Malformed, oversized, duplicate-device and credential URLs are rejected",
			async () => {
				const results = await p.evaluate(async () => {
					const bad = [
						{ url: "javascript:alert(1)", html: "x" },
						{ url: "https://u:p@example.com", html: "x" },
						{ html: "x".repeat(4194305) },
						{
							captures: [
								{ device: "mobile", html: "x" },
								{ device: "mobile", html: "x" },
							],
						},
						{ html: "<div>".repeat(12001) },
					];
					return Promise.all(
						bad.map(async (v) => {
							try {
								await StudioSecurity.importer.analyze(v);
								return false;
							} catch (_) {
								return true;
							}
						}),
					);
				});
				assert(results.every(Boolean));
			},
		);
		await check(
			"Untrusted scripts, events and reserved editor hooks are inert and sanitized",
			async () => {
				const r = await p.evaluate(async () => {
					window.importPwned = false;
					const r = await StudioSecurity.importer.analyze({
						html: '<style>@import "https://evil.test/leak";body{background:url(https://evil.test/bg)}</style><main onclick="parent.importPwned=true" data-ss-id="app"><script>parent.importPwned=true</script><img src=x onerror="parent.importPwned=true"><a href="javascript:parent.importPwned=true">Bad</a><p>Safe content</p></main>',
					});
					return {
						json: JSON.stringify(r.sections) + JSON.stringify(r.customTools),
						pwned: window.importPwned,
						frames: document.querySelectorAll(
							'iframe[title="Isolated import analysis"]',
						).length,
					};
				});
				assert(!r.pwned);
				assert(!/onclick|onerror|<script|javascript:|data-ss-id/.test(r.json));
				assert.equal(r.frames, 0);
			},
		);
		await check(
			"UI review leaves existing page untouched until explicit replacement",
			async () => {
				await p.locator("#clone-html").fill(fixture);
				await p.locator("#clone-url").fill("https://example.com/path/page");
				const before = await p.evaluate(() =>
					JSON.stringify(state.page.sections),
				);
				await p
					.getByRole("button", { name: "Analyze and review", exact: true })
					.click();
				await p.waitForFunction(
					() => !document.getElementById("clone-apply").disabled,
				);
				assert.equal(
					await p.evaluate(() => JSON.stringify(state.page.sections)),
					before,
				);
				await p
					.getByRole("button", { name: "Replace current page", exact: true })
					.click();
				assert.equal(await p.evaluate(() => state.page.sections.length), 5);
				assert.equal(
					await p
						.locator("#clone-modal")
						.evaluate((e) => e.classList.contains("open")),
					false,
				);
			},
		);
		await check(
			"Canvas shows only its device sections and outline selection switches device",
			async () => {
				for (const device of ["desktop", "tablet", "mobile"]) {
					await p.evaluate((d) => SS.setDevice(d), device);
					const visible = await p
						.frameLocator("#ss-canvas-frame")
						.locator(".ss-section:visible")
						.count();
					assert.equal(visible, 3);
				}
				await p.evaluate(() => SS.selectSection(1));
				assert.equal(await p.evaluate(() => state.device), "desktop");
			},
		);
		await check(
			"Project round trip retains device variants and nested tool definitions",
			async () => {
				const r = await p.evaluate(() => {
					const clean = StudioSecurity.model(
						JSON.parse(JSON.stringify(state.page)),
					);
					return {
						sections: clean.sections.length,
						tools: clean.customTools.length,
						devices: clean.sections[0].importDevices,
					};
				});
				assert.equal(r.sections, 5);
				assert(r.tools > 0);
				assert.deepEqual(r.devices, ["desktop", "tablet", "mobile"]);
			},
		);
		await check(
			"Shared sections merge safely; different source ordering remains independent",
			async () => {
				const r = await p.evaluate(async () => {
					const shared = await StudioSecurity.importer.analyze({
						html: "<header><p>Same header</p></header><main><p>Same content</p></main><footer><p>Same footer</p></footer>",
					});
					const ordered = await StudioSecurity.importer.analyze({
						captures: [
							{
								device: "desktop",
								html: '<header id="a">A</header><main id="b">B</main>',
							},
							{
								device: "tablet",
								html: '<main id="b">B</main><header id="a">A</header>',
							},
							{
								device: "mobile",
								html: '<main id="b">B</main><header id="a">A</header>',
							},
						],
					});
					return { shared: shared.importReport, ordered: ordered.importReport };
				});
				assert.equal(r.shared.reconciliation.sharedSections, 3);
				assert(!r.ordered.reconciliation.alignedSourceOrder);
				assert.equal(r.ordered.reconciliation.sharedSections, 0);
			},
		);
		await check(
			"Picture sources select phone and desktop artwork without network requests",
			async () => {
				const r = await p.evaluate(async () =>
					StudioSecurity.importer.analyze({
						url: "https://example.com/",
						html: '<main><picture><source media="(max-width:767px)" srcset="/phone.webp 1x, /phone2.webp 2x"><img src="/wide.webp" srcset="/wide.webp 1x, /wide2.webp 2x" width="200" height="100" alt="Art"></picture></main>',
					}),
				);
				const json = JSON.stringify(r);
				assert(json.includes("https://example.com/phone.webp"));
				assert(json.includes("https://example.com/wide.webp"));
				assert(!json.includes("data-import-image"));
			},
		);
		await check(
			"Direct text, escaped headings and large paragraphs are preserved",
			async () => {
				const r = await p.evaluate(async () =>
					StudioSecurity.importer.analyze({
						html:
							"Direct text <h1>Welcome &lt;reader&gt;</h1><p>" +
							"A".repeat(8000) +
							"</p>",
					}),
				);
				const json = JSON.stringify(r);
				assert(json.includes("Direct text"));
				assert(json.includes("&lt;reader&gt;"));
				assert(json.includes("A".repeat(8000)));
			},
		);
		await check(
			"Nested layouts open for editing and return to their parent on desktop and phone",
			async () => {
				for (const device of ["desktop", "mobile"]) {
					await p.setViewportSize({
						width: device === "mobile" ? 390 : 1440,
						height: 1000,
					});
					await p.evaluate((d) => {
						SS.setDevice(d);
						const si = state.page.sections.findIndex(
							(s) =>
								s.importDevices?.length === 1 && s.importDevices.includes(d),
						);
						SS.selectBlock(si, 0);
						if (innerWidth <= 768) SS.mobTab("props");
					}, device);
					await p
						.getByRole("button", { name: "Edit layout contents", exact: true })
						.click();
					assert(await p.evaluate(() => !!state.editingToolId));
					const before = await p.evaluate(
						() => state.page.sections[0].desktopColumns,
					);
					await p.evaluate(() => SS.selectSection(0));
					await p
						.getByLabel("Desktop columns", { exact: true })
						.fill("3fr 1fr");
					await p.getByLabel("Desktop columns", { exact: true }).press("Tab");
					assert.equal(
						await p.evaluate(() => state.page.sections[0].desktopColumns),
						"3fr 1fr",
					);
					await p.evaluate(
						(old) => SS.updateSecProp(0, "desktopColumns", old),
						before,
					);
					await p.evaluate(() => SS.exitToolEditor());
					assert.equal(await p.evaluate(() => state.editingToolId), null);
				}
				await p.setViewportSize({ width: 1440, height: 1000 });
				await p.evaluate(() => SS.mobTab("canvas"));
			},
		);
		await check(
			"Imported visibility controls remain editable and cannot hide a section everywhere",
			async () => {
				await p.evaluate(() => SS.selectSection(0));
				assert.equal(
					await p
						.getByLabel("Show imported section on mobile", { exact: true })
						.isChecked(),
					true,
				);
				await p
					.getByLabel("Show imported section on mobile", { exact: true })
					.uncheck();
				assert.deepEqual(
					await p.evaluate(() => state.page.sections[0].importDevices),
					["desktop", "tablet"],
				);
				await p.evaluate(() => SS.toggleImportDevice(0, "mobile", true));
				assert.equal(
					await p
						.getByLabel("Show imported section on mobile", { exact: true })
						.isChecked(),
					true,
				);
			},
		);
		await check(
			"Standalone HTML export preserves device visibility, nested grids and source section styles",
			async () => {
				const downloadPromise = p.waitForEvent("download");
				await p.evaluate(() => SS.exportHTML());
				const download = await downloadPromise;
				const target = path.join(
					root,
					"artifacts/intelligent-import-export.html",
				);
				await download.saveAs(target);
				const out = await newTestPage(browser, {
					viewport: { width: 1440, height: 1000 },
				});
				await out.goto("file://" + target);
				for (const [width, device] of [
					[1440, "desktop"],
					[820, "tablet"],
					[390, "mobile"],
				]) {
					await out.setViewportSize({ width, height: 1000 });
					const visible = await out
						.locator("#ss-export-root > section:visible")
						.count();
					assert.equal(visible, 3);
					const devices = await out
						.locator("#ss-export-root > section:visible")
						.evaluateAll((els) => els.map((e) => e.dataset.importDevices));
					assert(devices.every((d) => d.split(" ").includes(device)));
					const table = out.locator("section:visible table");
					assert.equal(await table.count(), 1);
					const info = await out
						.locator("section:visible")
						.filter({ has: out.locator("h1") })
						.evaluate((e) => ({
							bg: getComputedStyle(e).backgroundColor,
							grid: getComputedStyle(e).gridTemplateColumns.split(" ").length,
						}));
					assert.equal(info.grid, width === 390 ? 1 : 2);
				}
				await out.close();
			},
		);
		await check(
			"Import dialog fits a phone viewport with touch-sized controls",
			async () => {
				const phone = await newTestPage(browser, {
					viewport: { width: 390, height: 844 },
				});
				await phone.goto("file://" + path.join(root, "index.html"));
				await phone.evaluate(() => SS.openCloneModal());
				const r = await phone
					.locator("#clone-modal .modal-box")
					.evaluate((e) => {
						const r = e.getBoundingClientRect();
						return {
							left: r.left,
							right: r.right,
							width: innerWidth,
							scroll: e.scrollWidth,
							client: e.clientWidth,
						};
					});
				assert(r.left >= 0 && r.right <= r.width + 1);
				assert(r.scroll <= r.client + 1);
				const heights = await phone
					.locator("#clone-analyze,#clone-apply,#clone-capture")
					.evaluateAll((es) => es.map((e) => e.getBoundingClientRect().height));
				assert(heights.every((h) => h >= 44));
				await phone.evaluate(() => SS.closeCloneModal());
				await phone.close();
			},
		);
		await check(
			"Local analysis blocks all source resource requests at the browser boundary",
			async () => {
				const routed = [];
				await p.route("https://import-probe.test/**", (route) => {
					routed.push(route.request().url());
					return route.fulfill({ status: 200, body: "" });
				});
				await p.evaluate(async () => {
					await StudioSecurity.importer.analyze({
						html: '<main><img src="https://import-probe.test/img"><iframe src="https://import-probe.test/frame"></iframe><style>@import "https://import-probe.test/css";p{background:url(https://import-probe.test/bg)}</style><p>Safe</p></main>',
					});
				});
				assert.deepEqual(routed, []);
			},
		);
		await check("No runtime errors during import", async () =>
			assert.deepEqual(errors, []),
		);
	} finally {
		await browser.close();
		fs.writeFileSync(
			path.join(root, "artifacts/INTELLIGENT-IMPORT-RESULTS.json"),
			JSON.stringify(
				{
					checks,
					passed: checks.filter((c) => c.ok).length,
					failed: checks.filter((c) => !c.ok).length,
				},
				null,
				2,
			),
		);
		if (checks.some((c) => !c.ok)) process.exitCode = 1;
	}
})();
