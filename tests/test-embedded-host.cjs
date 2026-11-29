const fs = require("fs"),
	path = require("path"),
	assert = require("assert").strict;
const { launchBrowser, newTestPage } = require("./browser.cjs");
const root = path.resolve(__dirname, ".."),
	checks = [];
async function check(name, fn) {
	try {
		await fn();
		checks.push({ name, ok: true });
		console.log("PASS", name);
	} catch (e) {
		checks.push({ name, ok: false, error: e.stack });
		console.error("FAIL", name, e.message);
	}
}
(async () => {
	const browser = await launchBrowser();
	try {
		const p = await newTestPage(browser, {
			viewport: { width: 1440, height: 1000 },
		});
		p.on("dialog", (d) => d.accept());
		await p.goto("file://" + path.join(root, "index.html"));
		await p.evaluate(() => {
			window.fixture = () => ({
				protocol: 1,
				context: {
					app: "app",
					runtime: "runtime-1",
					project: "design",
					author: "author",
				},
				revision: 1,
				capabilities: { save: true, apply: true, review: true, read: true },
				catalog: [
					{
						component: "summary",
						componentVersion: 1,
						propsSchema: {
							type: "object",
							properties: { showAvatar: { type: "boolean" } },
							required: ["showAvatar"],
						},
						defaults: { showAvatar: true },
						providers: ["community"],
					},
				],
				providers: [
					{
						id: "community",
						readOnly: true,
						paramsSchema: { type: "object", properties: {} },
						resultSchema: {
							type: "object",
							properties: { name: { type: "string" } },
							required: ["name"],
						},
					},
				],
				project: {
					safestudio: "1.0",
					type: "project",
					name: "App project",
					pages: [
						{
							id: "home",
							title: "Home",
							sections: [
								{
									layoutKey: "text-full",
									blocks: [{ role: "text", content: "<p>Hello</p>" }],
								},
							],
							handlers: {},
						},
					],
					tools: [],
				},
				callbacks: {
					save: async (r) => ({
						saved: true,
						revision: r.expectedRevision + 1,
					}),
					apply: async (r) => ({ applied: true, revision: r.revision }),
					review: async (r) => ({ requested: true, revision: r.revision }),
					read: async () => ({ data: { name: "Private live community" } }),
				},
			});
		});
		await check(
			"Versioned mount loads authoritative project and starts clean",
			async () => {
				const r = await p.evaluate(() => StudioEmbedded.mount(fixture()));
				assert(!r.dirty);
				assert.equal(r.revision, 1);
			},
		);
		await check(
			"Structured components and typed props survive project round trip",
			async () => {
				const r = await p.evaluate(() => {
					SS.selectSection(0);
					StudioEmbedded.insert("summary");
					return StudioEmbedded.snapshot();
				});
				assert.equal(
					r.pages[0].sections[0].blocks[1].hostComponent.component,
					"summary",
				);
				assert.equal(
					r.pages[0].sections[0].blocks[1].hostComponent.props.showAvatar,
					true,
				);
			},
		);
		await check(
			"Unsupported component versions round trip and block publication",
			async () => {
				const r = await p.evaluate(async () => {
					state.page.sections[0].blocks[1].hostComponent.componentVersion = 999;
					save();
					let failed = false;
					try {
						await StudioEmbedded.save();
					} catch (_) {
						failed = true;
					}
					const preserved =
						StudioEmbedded.snapshot().pages[0].sections[0].blocks[1]
							.hostComponent.componentVersion;
					state.page.sections[0].blocks[1].hostComponent.componentVersion = 1;
					save();
					return { failed, preserved };
				});
				assert(r.failed);
				assert.equal(r.preserved, 999);
			},
		);
		await check(
			"Typed schemas reject unknown fields and forged provider names",
			async () => {
				const r = await p.evaluate(() => {
					let count = 0;
					for (const [props, binding] of [
						[{ showAvatar: "yes" }, null],
						[{ showAvatar: true, sql: "DROP" }, null],
						[{ showAvatar: true }, { provider: "admin", params: {} }],
					])
						try {
							StudioEmbedded.update(0, 1, props, binding);
						} catch (_) {
							count++;
						}
					return count;
				});
				assert.equal(r, 3);
			},
		);
		await check(
			"Save requires acknowledgement and advances exact expected revision",
			async () => {
				const r = await p.evaluate(() => StudioEmbedded.save());
				assert.equal(r.revision, 2);
				assert(!r.dirty);
			},
		);
		await check("Apply and review use the saved revision", async () => {
			const r = await p.evaluate(async () => ({
				apply: await StudioEmbedded.apply(),
				review: await StudioEmbedded.review(),
			}));
			assert.equal(r.apply.revision, 2);
			assert.equal(r.review.revision, 2);
		});
		await check(
			"Conflict retains unsaved draft and server revision",
			async () => {
				const r = await p.evaluate(async () => {
					const o = fixture();
					o.callbacks.save = async () => ({ saved: false, conflict: true });
					StudioEmbedded.mount(o);
					state.page.title = "Local unsaved";
					save();
					try {
						await StudioEmbedded.save();
					} catch (_) {}
					return { ...StudioEmbedded.status(), title: state.page.title };
				});
				assert(r.dirty);
				assert.equal(r.revision, 1);
				assert.equal(r.title, "Local unsaved");
				assert(r.phase.includes("conflict"));
			},
		);
		await check("Concurrent edits during a save remain dirty", async () => {
			const r = await p.evaluate(async () => {
				const o = fixture();
				o.callbacks.save = () =>
					new Promise((resolve) => (window.finishSave = resolve));
				StudioEmbedded.mount(o);
				state.page.title = "First";
				save();
				const saving = StudioEmbedded.save();
				state.page.title = "Second";
				save();
				finishSave({ saved: true, revision: 2 });
				await saving;
				return StudioEmbedded.status();
			});
			assert(r.dirty);
			assert.equal(r.revision, 2);
		});
		await check(
			"Runtime switch aborts pending reads and rejects stale responses",
			async () => {
				const r = await p.evaluate(async () => {
					const o = fixture();
					o.callbacks.read = () =>
						new Promise((resolve) => (window.finishRead = resolve));
					StudioEmbedded.mount(o);
					SS.selectSection(0);
					StudioEmbedded.insert("summary");
					StudioEmbedded.update(
						0,
						1,
						{ showAvatar: true },
						{ provider: "community", params: {} },
					);
					StudioEmbedded.setIdentity({
						mode: "authenticated",
						label: "App user",
						version: "session-one",
					});
					const reading = StudioEmbedded.read(
						state.page.sections[0].blocks[1].hostComponent,
					).then(
						() => false,
						() => true,
					);
					const next = fixture();
					next.context.runtime = "runtime-2";
					StudioEmbedded.mount(next);
					finishRead({ data: { name: "Old private data" } });
					return reading;
				});
				assert(r);
			},
		);
		await check(
			"Live provider results never enter snapshot or browser recovery",
			async () => {
				const r = await p.evaluate(async () => {
					StudioEmbedded.mount(fixture());
					SS.selectSection(0);
					StudioEmbedded.insert("summary");
					StudioEmbedded.update(
						0,
						1,
						{ showAvatar: true },
						{ provider: "community", params: {} },
					);
					StudioEmbedded.setIdentity({
						mode: "authenticated",
						label: "App user",
						version: "session-two",
					});
					const data = await StudioEmbedded.read(
						state.page.sections[0].blocks[1].hostComponent,
					);
					return {
						data,
						snapshot: JSON.stringify(StudioEmbedded.snapshot()),
						stored: Object.values(localStorage).join(" "),
					};
				});
				assert.equal(r.data.name, "Private live community");
				assert(!r.snapshot.includes("Private live community"));
				assert(!r.stored.includes("Private live community"));
			},
		);
		await check(
			"Recovery is explicit and restores only the matching scoped draft as unsaved",
			async () => {
				const r = await p.evaluate(() => {
					state.page.title = "Recover this";
					save();
					const o = fixture();
					StudioEmbedded.mount(o);
					const before = state.page.title;
					StudioEmbedded.recover();
					return {
						before,
						after: state.page.title,
						dirty: StudioEmbedded.status().dirty,
					};
				});
				assert.equal(r.before, "Home");
				assert.equal(r.after, "Recover this");
				assert(r.dirty);
			},
		);
		await check(
			"Actions and unapproved renderer origins fail closed",
			async () => {
				const r = await p.evaluate(async () => {
					let n = 0;
					try {
						await StudioEmbedded.action("pay", {});
					} catch (_) {
						n++;
					}
					try {
						StudioEmbedded.connectRenderer({
							url: "https://evil.test",
							origin: "https://evil.test",
							readOnly: true,
						});
					} catch (_) {
						n++;
					}
					return n;
				});
				assert.equal(r, 2);
			},
		);
		await check(
			"Forged preview messages cannot invoke management operations",
			async () => {
				const r = await p.evaluate(() => {
					const before = StudioEmbedded.status().revision;
					window.dispatchEvent(
						new MessageEvent("message", {
							origin: "https://evil.test",
							data: { protocol: 1, type: "apply", runtime: "runtime-1" },
						}),
					);
					return StudioEmbedded.status().revision === before;
				});
				assert(r);
			},
		);
		await check(
			"Phone toolbar and component inspector fit the viewport",
			async () => {
				await p.setViewportSize({ width: 390, height: 844 });
				await p.evaluate(() => {
					SS.selectBlock(0, 1);
					SS.mobTab("props");
				});
				const r = await p
					.locator("#ss-embedded-bar")
					.evaluate((e) => ({ width: e.scrollWidth, client: e.clientWidth }));
				assert(r.width <= r.client + 1);
			},
		);
		await check(
			"A real cross-origin renderer receives typed reads but cannot invoke apply",
			async () => {
				const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
				const renderer = fs
					.readFileSync(
						path.join(root, "integrations/connected-renderer.html"),
						"utf8",
					)
					.replace(
						"<script>",
						'<script>window.STUDIO_CONTROL_ORIGIN="https://studio.test";',
					);
				const q = await newTestPage(browser);
				await q.route("https://studio.test/**", (r) =>
					r.fulfill({ contentType: "text/html", body: html }),
				);
				await q.route("https://renderer.test/**", (r) =>
					r.fulfill({ contentType: "text/html", body: renderer }),
				);
				await q.goto("https://studio.test/", { waitUntil: "domcontentloaded" });
				await q.evaluate(() => {
					window.applied = 0;
					StudioEmbedded.mount({
						protocol: 1,
						context: { app: "app", runtime: "r1", project: "p1", author: "u1" },
						revision: 1,
						capabilities: {
							read: true,
							rendererOrigins: ["https://renderer.test"],
						},
						catalog: [
							{
								component: "summary",
								componentVersion: 1,
								propsSchema: { type: "object", properties: {} },
								providers: ["summary-read"],
							},
						],
						providers: [
							{
								id: "summary-read",
								readOnly: true,
								paramsSchema: { type: "object", properties: {} },
								resultSchema: {
									type: "object",
									properties: { title: { type: "string" } },
								},
							},
						],
						project: {
							type: "project",
							pages: [
								{
									id: "home",
									title: "Home",
									sections: [
										{
											layoutKey: "text-full",
											blocks: [
												{
													role: "content",
													hostComponent: {
														id: "c1",
														type: "host-component",
														adapter: "qbix",
														component: "summary",
														componentVersion: 1,
														props: {},
														binding: { provider: "summary-read", params: {} },
													},
												},
											],
										},
									],
								},
							],
							tools: [],
						},
						callbacks: {
							read: async () => ({ data: { title: "Live private fixture" } }),
							apply: async () => {
								window.applied++;
							},
						},
					});
					StudioEmbedded.connectRenderer({
						url: "https://renderer.test/view",
						origin: "https://renderer.test",
						readOnly: true,
					});
					StudioEmbedded.setIdentity({
						mode: "authenticated",
						label: "App user",
						version: "s1",
					});
				});
				await q
					.frameLocator('iframe[title="Connected application preview"]')
					.locator("pre")
					.filter({ hasText: "Live private fixture" })
					.waitFor();
				assert.equal(await q.evaluate(() => applied), 0);
				assert(
					!(
						await q.evaluate(() => JSON.stringify(StudioEmbedded.snapshot()))
					).includes("Live private fixture"),
				);
				await q.evaluate(() => StudioEmbedded.setIdentity(null));
				assert.equal(
					await q
						.locator('iframe[title="Connected application preview"]')
						.count(),
					0,
				);
			},
		);
		await check("Disposal restores standalone mode", async () => {
			assert.equal(
				await p.evaluate(() => {
					StudioEmbedded.dispose();
					return StudioEmbedded.status().mode;
				}),
				"standalone",
			);
		});
	} finally {
		await browser.close();
		fs.writeFileSync(
			path.join(root, "artifacts/EMBEDDED-HOST-RESULTS.json"),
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
