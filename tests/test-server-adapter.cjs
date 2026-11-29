const fs = require("fs"),
	path = require("path"),
	assert = require("assert").strict;
const { launchBrowser, newTestPage } = require("./browser.cjs");
const root = path.resolve(__dirname, ".."),
	checks = [],
	errors = [];
async function check(name, fn) {
	try {
		const detail = await fn();
		checks.push({ name, ok: true, detail });
		console.log("PASS", name);
	} catch (error) {
		checks.push({ name, ok: false, error: error.stack });
		console.error("FAIL", name, error.message);
	}
}
function project(title = "Server page") {
	return {
		safestudio: "1.0",
		type: "project",
		name: title,
		pages: [
			{
				id: "server-home",
				title,
				sections: [
					{
						layoutKey: "text-2col",
						desktopColumns: "4fr 1fr",
						blocks: [
							{
								role: "text",
								tool: "html",
								content: "<h1>Static content</h1>",
							},
							{ role: "text", tool: "text", content: "<p>Aside</p>" },
						],
					},
				],
				handlers: {},
			},
		],
		tools: [],
	};
}
(async () => {
	const browser = await launchBrowser();
	try {
		const context = await browser.newContext({
			viewport: { width: 1440, height: 1000 },
		});
		await context.route(/^https?:\/\//, (route) =>
			route.fulfill({ status: 404, body: "" }),
		);
		const open = async (scope) => {
			const p = await context.newPage();
			p.on("pageerror", (e) => errors.push(e.message));
			p.on("dialog", (d) => d.accept());
			if (scope !== undefined)
				await p.addInitScript((scope) => {
					window.__STUDIO_SCOPE__ = scope;
				}, scope);
			await p.goto("file://" + path.join(root, "index.html"));
			return p;
		};
		let a, b, plain;
		await check(
			"Server draft and recovery storage is namespaced for app/runtime/project/user scopes",
			async () => {
				a = await open("app/runtime-a/project-one/user-one");
				await a.evaluate(() => {
					state.page.title = "Private A";
					SS.save();
					SS.createRecoveryCheckpoint();
				});
				b = await open("app/runtime-b/project-two/user-two");
				assert.notEqual(await b.evaluate(() => state.page.title), "Private A");
				await b.evaluate(() => {
					state.page.title = "Private B";
					SS.save();
					SS.createRecoveryCheckpoint();
				});
				const r = await b.evaluate(() => ({
					a: JSON.parse(
						localStorage.getItem(
							"ss-server:app/runtime-a/project-one/user-one:ss-page",
						),
					).title,
					b: JSON.parse(StudioHostStorage.getItem("ss-page")).title,
					recovery: JSON.parse(StudioHostStorage.getItem("ss-recovery")).page
						.title,
					plain: localStorage.getItem("ss-page"),
				}));
				assert.equal(r.a, "Private A");
				assert.equal(r.b, "Private B");
				assert.equal(r.recovery, "Private B");
				assert.equal(r.plain, null);
				return r;
			},
		);
		await check(
			"Standalone drafts retain their original storage keys and do not read scoped drafts",
			async () => {
				plain = await open();
				assert.notEqual(
					await plain.evaluate(() => state.page.title),
					"Private A",
				);
				await plain.evaluate(() => {
					state.page.title = "Standalone";
					SS.save();
				});
				assert.equal(
					await plain.evaluate(
						() => JSON.parse(localStorage.getItem("ss-page")).title,
					),
					"Standalone",
				);
				await a.reload();
				assert.equal(await a.evaluate(() => state.page.title), "Private A");
			},
		);
		await check(
			"Scoped removeItem cannot delete another project or the standalone draft",
			async () => {
				await b.evaluate(() => StudioHostStorage.removeItem("ss-recovery"));
				assert.equal(
					await b.evaluate(() => StudioHostStorage.getItem("ss-recovery")),
					null,
				);
				assert(
					await a.evaluate(() => !!StudioHostStorage.getItem("ss-recovery")),
				);
				assert(await plain.evaluate(() => !!localStorage.getItem("ss-page")));
			},
		);
		await check(
			"Static server snapshots resolve authored columns without changing the live model",
			async () => {
				await a.evaluate((p) => window.loadServerProject(p), project());
				const r = await a.evaluate(() => {
					const before = JSON.stringify(state.page);
					const result = window.getServerProjectSnapshot();
					return {
						snapshot: result,
						unchanged: before === JSON.stringify(state.page),
						active: window.getServerActivePageId(),
					};
				});
				assert.equal(r.active, "server-home");
				assert(r.unchanged);
				assert.equal(r.snapshot.pages[0].sections[0].desktopColumns, "4fr 1fr");
				assert(
					r.snapshot.pages[0].sections[0].blocks.every(
						(b) => b.tool === "html",
					),
				);
				assert(
					r.snapshot.pages[0].sections[0].blocks[0].content.includes(
						"Static content",
					),
				);
				return {
					active: r.active,
					columns: r.snapshot.pages[0].sections[0].desktopColumns,
				};
			},
		);
		await check(
			"Native options and nested custom tools fail closed in the static server adapter",
			async () => {
				const r = await a.evaluate(() => {
					const original = JSON.stringify(state.page);
					let native = false,
						nested = false;
					state.page.sections[0].blocks[0].tool = "Streams/video";
					state.page.sections[0].blocks[0].toolOptions = {
						url: "https://example.com/video",
					};
					try {
						getServerProjectSnapshot();
					} catch (e) {
						native = e.message.includes("connected tool adapter");
					}
					state.page = JSON.parse(original);
					const id = "_custom/server-test";
					state.page.customTools.push({
						id,
						name: "Nested",
						kind: "nested-layout",
						structure: {
							sections: [
								{
									layoutKey: "text-full",
									blocks: [{ role: "text", content: "<p>Nested</p>" }],
								},
							],
							handlers: {},
						},
					});
					state.page.sections[0].blocks[0].tool = id;
					try {
						getServerProjectSnapshot();
					} catch (e) {
						nested = e.message.includes("connected tool adapter");
					}
					state.page = JSON.parse(original);
					renderAll();
					return { native, nested };
				});
				assert(r.native && r.nested);
			},
		);
		await check(
			"Intelligent nested imports keep their standalone export path and are not silently flattened for Server",
			async () => {
				const r = await a.evaluate(async () => {
					const backup = state.page;
					const imported = await StudioSecurity.importer.analyze({
						html: '<main style="display:grid;grid-template-columns:4fr 1fr"><article><div><p>Nested import</p></div></article><aside><p>Side</p></aside></main>',
					});
					state.page = { ...state.page, ...imported };
					state.project = null;
					let rejected = false;
					try {
						getServerProjectSnapshot();
					} catch (e) {
						rejected = e.message.includes("connected tool adapter");
					}
					const snap = getProjectSnapshot();
					state.page = backup;
					state.project = null;
					renderAll();
					return {
						rejected,
						sections: snap.pages[0].sections.length,
						tools: snap.tools.length,
					};
				});
				assert(r.rejected);
				assert(r.sections > 0 && r.tools > 0);
			},
		);
		await check(
			"Malformed server projects are rejected before replacing the current draft",
			async () => {
				const r = await a.evaluate(() => {
					const before = JSON.stringify(state.page);
					let failed = false;
					try {
						loadServerProject({ type: "project", pages: [] });
					} catch (_) {
						failed = true;
					}
					return { failed, unchanged: before === JSON.stringify(state.page) };
				});
				assert(r.failed && r.unchanged);
			},
		);
		await check(
			"Server loads unwind nested editing and close desktop/mobile handler panes",
			async () => {
				await a.evaluate(() => {
					state.page.customTools = [
						{
							id: "_custom/load-test",
							name: "Old layout",
							kind: "nested-layout",
							structure: {
								sections: [
									{
										layoutKey: "text-full",
										blocks: [{ role: "text", content: "Old" }],
									},
								],
							},
						},
					];
					SS.enterToolEditor("_custom/load-test");
					state.codeOpen = true;
					document.getElementById("ide-panels").classList.add("open");
					document
						.getElementById("code-panel")
						.classList.add("open", "mob-active");
				});
				await a.evaluate(
					(p) => loadServerProject(p),
					project("New server page"),
				);
				const r = await a.evaluate(() => ({
					editing: state.editingToolId,
					depth: state._toolEditorStack.length,
					title: state.page.title,
					code: state.codeOpen,
					panes: document.querySelectorAll(
						"#ide-panels.open,#code-panel.open,#code-panel.mob-active",
					).length,
				}));
				assert.equal(r.editing, null);
				assert.equal(r.depth, 0);
				assert.equal(r.title, "New server page");
				assert(!r.code);
				assert.equal(r.panes, 0);
			},
		);
		await check(
			"Phone server project load and static snapshot preserve the selected page",
			async () => {
				const p = await newTestPage(browser, {
					viewport: { width: 390, height: 844 },
				});
				p.on("pageerror", (e) => errors.push(e.message));
				await p.addInitScript(() => {
					window.__STUDIO_SCOPE__ = "phone-scope";
				});
				await p.goto("file://" + path.join(root, "index.html"));
				await p.evaluate(
					(data) => loadServerProject(data),
					project("Phone server project"),
				);
				const r = await p.evaluate(() => ({
					id: getServerActivePageId(),
					name: getServerProjectSnapshot().name,
					scope: JSON.parse(StudioHostStorage.getItem("ss-page")).title,
					overflow: document.documentElement.scrollWidth > innerWidth,
				}));
				assert.equal(r.id, "server-home");
				assert.equal(r.name, "Phone server project");
				assert.equal(r.scope, "Phone server project");
				assert(!r.overflow);
			},
		);
		await check(
			"Unavailable browser storage leaves the editor usable and reports save failures",
			async () => {
				const p = await newTestPage(browser);
				p.on("pageerror", (e) => errors.push(e.message));
				await p.addInitScript(() =>
					Object.defineProperty(window, "localStorage", {
						get() {
							throw new DOMException("Disabled", "SecurityError");
						},
					}),
				);
				await p.goto("file://" + path.join(root, "index.html"));
				const r = await p.evaluate(() => {
					state.page.title = "Can still edit";
					SS.save();
					return {
						title: state.page.title,
						error: state._lastSaveError,
						api: typeof getServerProjectSnapshot,
					};
				});
				assert.equal(r.title, "Can still edit");
				assert(r.error);
				assert.equal(r.api, "function");
			},
		);
		await check("Combined adapter has no uncaught browser errors", async () =>
			assert.deepEqual(errors, []),
		);
	} finally {
		await browser.close();
		fs.writeFileSync(
			path.join(root, "artifacts/SERVER-ADAPTER-RESULTS.json"),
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
