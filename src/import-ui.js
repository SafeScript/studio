/* A review step precedes any mutation of the current page. */
(function () {
	let pending = null,
		generation = 0,
		controller = null;
	SS.toggleImportDevice = function (si, device, checked) {
		const sec = state.page.sections[si];
		const devices = Array.isArray(sec.importDevices)
			? sec.importDevices.slice()
			: ["desktop", "tablet", "mobile"];
		const next = devices.filter((d) => d !== device);
		if (checked) next.push(device);
		if (!next.length) {
			showToast("Keep at least one visible device.", "err");
			renderProps();
			return;
		}
		SS.updateSecProp(si, "importDevices", next);
	};
	const oldClose = SS.closeCloneModal;
	const el = (id) => document.getElementById(id);
	const field = (id, label, placeholder) =>
		'<label for="' +
		id +
		'">' +
		label +
		'</label><textarea id="' +
		id +
		'" placeholder="' +
		placeholder +
		'"></textarea>';
	SS.openCloneModal = function () {
		generation++;
		pending = null;
		if (controller) controller.abort();
		el("clone-modal").classList.add("open");
		el("intelligent-import-controls").innerHTML =
			"<style>#clone-modal .modal-box{max-width:720px;width:calc(100% - 20px);max-height:calc(100dvh - 24px);overflow:auto}#clone-modal label{display:block;margin:10px 0 5px;font-size:13px}#clone-modal textarea,#clone-modal input[type=url]{box-sizing:border-box;width:100%;max-width:100%;min-width:0;padding:10px;color:var(--theme-fg);background:var(--theme-bg-3);border:1px solid var(--theme-border);border-radius:6px}#clone-modal textarea{height:120px;font-family:monospace}#clone-modal button,#clone-modal input[type=file]{min-height:44px}#clone-status{white-space:pre-wrap;font-size:12px;line-height:1.5;overflow-wrap:anywhere}.clone-import-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.clone-import-actions button{flex:1;min-width:120px}</style>" +
			"<p>Preserve content and nested layouts. Compare desktop, tablet and phone versions before replacing this page. Each device variant stays editable.</p>" +
			'<label for="clone-url">Original page URL (resolves relative links and images)</label><input type="url" id="clone-url" placeholder="https://example.com/page">' +
			'<div class="clone-import-actions"><button class="btn-secondary" id="clone-capture" onclick="SS.captureWebsiteImport()">Capture three devices</button><label>Upload capture bundle or HTML<input id="clone-file" type="file" accept=".json,.html,.htm" onchange="SS.readWebsiteImport(this)"></label></div>' +
			'<p id="clone-capture-help"></p>' +
			field(
				"clone-html",
				"Desktop HTML",
				"Paste full HTML, including inline styles",
			) +
			'<details><summary style="min-height:44px;cursor:pointer">Separate tablet and phone responses (optional)</summary>' +
			field(
				"clone-tablet",
				"Tablet HTML",
				"Leave empty to simulate desktop HTML at tablet width",
			) +
			field(
				"clone-mobile",
				"Phone HTML",
				"Leave empty to simulate desktop HTML at phone width",
			) +
			"</details>" +
			'<div class="clone-import-actions"><button class="btn-primary" id="clone-analyze" onclick="SS.cloneFromHTML()">Analyze and review</button><button class="btn-primary" id="clone-apply" onclick="SS.applyWebsiteImport()" disabled>Replace current page</button></div><div id="clone-status" role="status" aria-live="polite"></div>';
		const has = StudioSecurity.hasImportCapture();
		el("clone-capture").disabled = !has;
		el("clone-capture-help").textContent = has
			? "Connected capture service checks each device separately."
			: "No capture service connected. Paste HTML or upload a three-device capture bundle. One HTML response can simulate viewport changes, but cannot verify what a server sends to another device.";
		for (const id of [
			"clone-url",
			"clone-html",
			"clone-tablet",
			"clone-mobile",
		])
			el(id).addEventListener("input", () => {
				generation++;
				pending = null;
				el("clone-apply").disabled = true;
			});
	};
	SS.closeCloneModal = function () {
		generation++;
		pending = null;
		if (controller) controller.abort();
		oldClose();
	};
	async function review(input) {
		const version = ++generation;
		pending = null;
		el("clone-apply").disabled = true;
		el("clone-status").textContent =
			"Analyzing nested layouts at 1440, 820 and 390 pixels…";
		try {
			const result = await StudioSecurity.importer.analyze(input);
			if (version !== generation) return;
			pending = result;
			const report = result.importReport;
			el("clone-status").textContent =
				result.title +
				"\n" +
				report.sections +
				" sections · " +
				report.reconciliation.sharedSections +
				" shared · " +
				report.nestedLayouts +
				" nested layouts\n" +
				report.devices
					.map(
						(d) => d.device + ": " + d.sections + " sections — " + d.evidence,
					)
					.join("\n") +
				"\n\nReview:\n" +
				report.warnings.map((w) => "• " + w).join("\n");
			el("clone-apply").disabled = false;
		} catch (error) {
			if (version === generation)
				el("clone-status").textContent =
					"Import could not be analyzed: " + error.message;
		}
	}
	SS.cloneFromHTML = function () {
		return review({
			url: el("clone-url").value.trim(),
			html: el("clone-html").value,
			tabletHTML: el("clone-tablet").value,
			mobileHTML: el("clone-mobile").value,
		});
	};
	SS.readWebsiteImport = async function (input) {
		const file = input.files[0];
		if (!file) return;
		if (file.size > 16 * 1024 * 1024) {
			el("clone-status").textContent = "Import file exceeds 16 MiB.";
			return;
		}
		const token = ++generation;
		try {
			const text = await file.text();
			if (token !== generation) return;
			if (/\.json$/i.test(file.name)) {
				const data = JSON.parse(text);
				if (!data || !Array.isArray(data.captures))
					throw new Error("Expected a captures array.");
				if (data.url) el("clone-url").value = data.url;
				await review({ url: el("clone-url").value, captures: data.captures });
			} else {
				el("clone-html").value = text;
				await SS.cloneFromHTML();
			}
		} catch (error) {
			if (token === generation) el("clone-status").textContent = error.message;
		}
	};
	SS.captureWebsiteImport = async function () {
		const token = ++generation;
		pending = null;
		el("clone-apply").disabled = true;
		if (controller) controller.abort();
		controller = new AbortController();
		el("clone-status").textContent =
			"Capturing desktop, tablet and phone responses…";
		try {
			const result = await StudioSecurity.captureImport(
				el("clone-url").value.trim(),
				controller.signal,
			);
			if (token === generation)
				await review({
					url: el("clone-url").value.trim(),
					captures: result.captures,
				});
		} catch (error) {
			if (token === generation) el("clone-status").textContent = error.message;
		}
	};
	SS.applyWebsiteImport = function () {
		if (!pending) return;
		const imported = StudioSecurity.model(pending);
		pushUndo("Import website");
		state.page.title = imported.title;
		state.page.sections = imported.sections;
		state.page.seo = imported.seo;
		state.page.customTools = (state.page.customTools || []).concat(
			imported.customTools,
		);
		state.page.importReport = imported.importReport;
		state.handlers = {};
		state.sel = null;
		_syncCustomToolsToBT();
		setDevice("desktop");
		updatePageTitleUI();
		renderAll();
		renderProjectTabs();
		save();
		SS.closeCloneModal();
		showToast(
			"Imported. Check desktop, tablet and phone previews; select a nested block and choose Edit layout contents.",
			"ok",
		);
	};
})();
