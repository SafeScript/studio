const fs = require("fs"),
	path = require("path"),
	http = require("http"),
	assert = require("assert").strict;
const { captureSite, privateIP } = require("../tools/capture-site.cjs");
const { launchBrowser, newTestPage } = require("./browser.cjs");
const checks = [],
	root = path.resolve(__dirname, "..");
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
(async () => {
	const seen = [];
	const server = http.createServer((req, res) => {
		if (req.url === "/styles.css") {
			res.setHeader("Content-Type", "text/css");
			return res.end(
				"body{margin:0;color:rgb(17,34,51)}main{display:grid;grid-template-columns:4fr 1fr;gap:16px}@media(max-width:1023px){main{grid-template-columns:2fr 1fr}}@media(max-width:767px){main{grid-template-columns:1fr}}",
			);
		}
		const ua = req.headers["user-agent"] || "",
			device = /iPad/.test(ua)
				? "tablet"
				: /iPhone/.test(ua)
					? "mobile"
					: "desktop";
		seen.push(device);
		res.setHeader("Content-Type", "text/html");
		res.setHeader("Vary", "User-Agent");
		res.end(
			'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Capture test</title><link rel="stylesheet" href="/styles.css"><main><article><h1>' +
				device +
				' from server</h1><p id="dynamic">Before</p></article><aside><p>Aside</p></aside></main><script>document.getElementById("dynamic").textContent="Rendered by source JavaScript"</script>',
		);
	});
	await new Promise((r) => server.listen(0, "127.0.0.1", r));
	let browser;
	try {
		const url = "http://127.0.0.1:" + server.address().port + "/";
		let bundle;
		await check(
			"Capture CLI rejects private destinations by default",
			async () => {
				await assert.rejects(captureSite(url), /Private/);
				assert(privateIP("127.0.0.1"));
				assert(privateIP("169.254.169.254"));
				assert(privateIP("::1"));
				assert(!privateIP("8.8.8.8"));
			},
		);
		await check(
			"Real browser requests use separate desktop, tablet and phone identities",
			async () => {
				bundle = await captureSite(url, { allowPrivate: true });
				assert.deepEqual(
					bundle.captures.map((c) => c.device),
					["desktop", "tablet", "mobile"],
				);
				assert.deepEqual(seen, ["desktop", "tablet", "mobile"]);
				for (const c of bundle.captures) {
					assert(c.html.includes(c.device + " from server"));
					assert(c.html.includes("Rendered by source JavaScript"));
					assert(!c.html.includes("<script"));
					assert(c.computed);
					assert(c.viewport.width > 0);
				}
				return bundle.captures.map((c) => ({
					device: c.device,
					width: c.viewport.width,
				}));
			},
		);
		if (bundle) {
			browser = await launchBrowser();
			const p = await newTestPage(browser, {
				viewport: { width: 1440, height: 1000 },
			});
			await p.goto("file://" + path.join(root, "index.html"));
			await check(
				"Captured computed styles reproduce external CSS despite sandboxed local analysis",
				async () => {
					const r = await p.evaluate(async (bundle) => {
						const r = await StudioSecurity.importer.analyze(bundle);
						return {
							grids: r.sections.map((s) => s.desktopColumns),
							report: r.importReport,
							json: JSON.stringify(r),
						};
					}, bundle);
					assert(Math.abs(parseFloat(r.grids[0]) - 4) < 0.01);
					assert(Math.abs(parseFloat(r.grids[1]) - 2) < 0.01);
					assert.equal(r.grids[2], "1fr");
					assert(
						r.report.devices.every((d) => d.evidence === "browser-capture"),
					);
					assert(
						!r.report.warnings.some((w) => w.includes("External stylesheets")),
					);
					for (const d of ["desktop", "tablet", "mobile"])
						assert(r.json.includes(d + " from server"));
					return r.grids;
				},
			);
			await check(
				"Capture bundle file upload reaches review without changing the page",
				async () => {
					await p.evaluate(() => SS.openCloneModal());
					const before = await p.evaluate(() =>
						JSON.stringify(state.page.sections),
					);
					await p
						.locator("#clone-file")
						.setInputFiles({
							name: "capture.json",
							mimeType: "application/json",
							buffer: Buffer.from(JSON.stringify(bundle)),
						});
					await p.waitForFunction(
						() => !document.getElementById("clone-apply").disabled,
					);
					assert(
						(await p.locator("#clone-status").innerText()).includes(
							"browser-capture",
						),
					);
					assert.equal(
						await p.evaluate(() => JSON.stringify(state.page.sections)),
						before,
					);
				},
			);
		}
	} finally {
		if (browser) await browser.close();
		await new Promise((r) => server.close(r));
		fs.writeFileSync(
			path.join(root, "artifacts/IMPORT-CAPTURE-RESULTS.json"),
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
