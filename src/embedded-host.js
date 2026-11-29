/* Trusted host API. Application payloads remain transient and never enter projects. */
(function () {
	"use strict";
	const ids = /^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,119}$/;
	let session = null,
		serial = 0,
		loading = false;
	const pending = new Set();
	function plain(v) {
		return StudioSecurity.model(v);
	}
	function id(v) {
		if (typeof v !== "string" || !ids.test(v))
			throw Error("Invalid registered identifier");
		return v;
	}
	function typed(value, schema = {}, depth = 0) {
		if (depth > 8) throw Error("Parameter nesting limit");
		if (
			schema.enum &&
			!schema.enum.some((v) => JSON.stringify(v) === JSON.stringify(value))
		)
			throw Error("Value is outside the approved choices");
		if (schema.type === "object") {
			if (!value || typeof value !== "object" || Array.isArray(value))
				throw Error("Expected object");
			const out = {};
			for (const key of Object.keys(value)) {
				if (!Object.prototype.hasOwnProperty.call(schema.properties || {}, key))
					throw Error("Unknown parameter: " + key);
				out[key] = typed(value[key], schema.properties[key], depth + 1);
			}
			for (const key of schema.required || [])
				if (!(key in out)) throw Error("Missing parameter: " + key);
			return out;
		}
		if (schema.type === "array") {
			if (!Array.isArray(value) || value.length > (schema.maxItems ?? 64))
				throw Error("Invalid list");
			return value.map((v) => typed(v, schema.items, depth + 1));
		}
		if (schema.type === "string") {
			if (
				typeof value !== "string" ||
				value.length > (schema.maxLength ?? 2000)
			)
				throw Error("Invalid text");
			return value;
		}
		if (schema.type === "boolean") {
			if (typeof value !== "boolean") throw Error("Expected boolean");
			return value;
		}
		if (schema.type === "number" || schema.type === "integer") {
			if (
				typeof value !== "number" ||
				!Number.isFinite(value) ||
				(schema.type === "integer" && !Number.isInteger(value)) ||
				value < (schema.minimum ?? -1000000) ||
				value > (schema.maximum ?? 1000000)
			)
				throw Error("Invalid number");
			return value;
		}
		throw Error("Unsupported parameter schema");
	}
	function visit(project, fn) {
		function sections(list) {
			for (const sec of list || []) for (const b of sec.blocks || []) fn(b);
		}
		for (const p of project.pages || []) sections(p.sections);
		for (const t of project.tools || []) sections(t.structure?.sections);
	}
	function snapshot() {
		const p = getProjectSnapshot();
		visit(p, (b) => {
			if (b.hostComponent) b.hostComponent = plain(b.hostComponent);
		});
		return p;
	}
	function signature() {
		return JSON.stringify(snapshot());
	}
	function check(project) {
		const issues = [];
		if (session.locked)
			for (const locked of session.locked) {
				const page = (project.pages || []).find((p) => p.id === locked.page);
				const sec = page?.sections?.find(
					(s, i) => (s.customId || String(i)) === locked.key,
				);
				if (JSON.stringify(sec) !== locked.value)
					issues.push("Application-owned region changed: " + locked.key);
			}
		visit(project, (b) => {
			if (b.hostComponent) {
				try {
					component(b.hostComponent);
				} catch (e) {
					issues.push(e.message);
				}
			}
			if (
				b.tool &&
				b.tool !== "html" &&
				b.tool !== "text" &&
				!String(b.tool).startsWith("_custom/") &&
				!(session.caps.nativeTools || []).includes(b.tool) &&
				b.tool !== "Streams/html"
			)
				issues.push("Native tool unsupported: " + b.tool);
		});
		function handlers(v) {
			if (!v || typeof v !== "object") return;
			for (const [k, x] of Object.entries(v)) {
				if (
					k === "handlers" &&
					!session.caps.handlers &&
					Object.values(x || {}).some((s) => typeof s === "string" && s.trim())
				)
					issues.push("Executable handlers are unavailable in this host");
				else if (typeof x === "object") handlers(x);
			}
		}
		handlers(project);
		return [...new Set(issues)];
	}
	function component(record) {
		if (
			record &&
			Object.keys(record).some(
				(k) =>
					![
						"id",
						"type",
						"adapter",
						"component",
						"componentVersion",
						"props",
						"binding",
					].includes(k),
			)
		)
			throw Error("Unsupported component field");
		if (
			record?.binding &&
			Object.keys(record.binding).some(
				(k) => !["provider", "params"].includes(k),
			)
		)
			throw Error("Unsupported binding field");
		if (
			!record ||
			record.type !== "host-component" ||
			record.adapter !== "qbix" ||
			!ids.test(record.id || "")
		)
			throw Error("Invalid component binding");
		const c = session.catalog.find(
			(c) =>
				c.component === record.component &&
				c.componentVersion === record.componentVersion,
		);
		if (!c) throw Error("Unsupported component/version: " + record.component);
		const props = typed(record.props || {}, c.propsSchema);
		let binding;
		if (record.binding) {
			const provider = session.providers.find(
				(p) => p.id === record.binding.provider && c.providers.includes(p.id),
			);
			if (!provider) throw Error("Provider is not approved for this component");
			binding = {
				provider: provider.id,
				params: typed(record.binding.params || {}, provider.paramsSchema),
			};
		}
		return {
			id: record.id,
			type: "host-component",
			adapter: "qbix",
			component: c.component,
			componentVersion: c.componentVersion,
			props,
			...(binding ? { binding } : {}),
		};
	}
	function recoveryKey() {
		return (
			"ss-embedded:" +
			JSON.stringify([
				location.origin,
				...["app", "runtime", "project", "author"].map(
					(k) => session.context[k],
				),
			])
		);
	}
	function status() {
		if (!session) return { mode: "standalone" };
		return {
			mode: "embedded",
			context: { ...session.context },
			revision: session.revision,
			appliedRevision: session.appliedRevision,
			dirty: session.dirty,
			phase: session.phase,
			identity: session.identity ? { ...session.identity } : null,
			issues: check(snapshot()),
		};
	}
	function draw() {
		const bar = document.getElementById("ss-embedded-bar");
		if (!bar || !session) return;
		bar.replaceChildren();
		const title = document.createElement("span");
		title.textContent =
			session.phase +
			" · " +
			(session.dirty
				? "Unsaved draft"
				: "Server revision " + session.revision) +
			(session.appliedRevision ? " · Applied " + session.appliedRevision : "");
		bar.append(title);
		for (const [name, label] of [
			["save", "Save to server"],
			["preview", "Connected preview"],
			["apply", "Apply saved revision"],
			["review", "Request review"],
		]) {
			const b = document.createElement("button");
			b.textContent = label;
			b.style.minHeight = "44px";
			b.disabled =
				!session.caps[name] ||
				!session.callbacks[name] ||
				session.phase === "saving";
			b.onclick = () =>
				api[name]().catch((e) => {
					session.phase = e.message;
					draw();
				});
			bar.append(b);
		}
		if (session.caps.actions)
			for (const action of session.actions) {
				const button = document.createElement("button");
				button.textContent = "External action: " + action.id;
				button.style.minHeight = "44px";
				button.onclick = () => {
					try {
						const raw = window.prompt(
							"Parameters for " + action.id + " (JSON)",
							JSON.stringify(action.defaults || {}),
						);
						if (raw !== null)
							api
								.action(action.id, JSON.parse(raw))
								.catch((e) => showToast(e.message, "err"));
					} catch (e) {
						showToast(e.message, "err");
					}
				};
				bar.append(button);
			}
		const identity = document.createElement("span");
		identity.textContent =
			"App user: " +
			(session.identity?.label || "Not connected") +
			" · Panel author: " +
			session.context.author;
		bar.append(identity);
		const catalog = document.createElement("select");
		catalog.setAttribute("aria-label", "Approved Qbix component");
		catalog.append(new Option("Choose component", ""));
		for (const c of session.catalog)
			catalog.append(new Option(c.label || c.component, c.component));
		bar.append(catalog);
		const add = document.createElement("button");
		add.textContent = "Add component";
		add.style.minHeight = "44px";
		add.onclick = () => {
			try {
				api.insert(catalog.value);
			} catch (e) {
				showToast(e.message, "err");
			}
		};
		bar.append(add);
		document.querySelectorAll(".block-tool-item").forEach((el) => {
			const name = el.getAttribute("data-tool-id");
			const allowed =
				!name ||
				name === "Streams/html" ||
				name.startsWith("_custom/") ||
				(session.caps.nativeTools || []).includes(name);
			el.style.display = allowed ? "" : "none";
		});
	}
	function changed() {
		if (!session || loading) return;
		try {
			session.dirty = signature() !== session.saved;
			session.phase = session.dirty ? "Editing" : "Saved";
			session.edit++;
			localStorage.setItem(
				recoveryKey(),
				JSON.stringify({ revision: session.revision, project: snapshot() }),
			);
		} catch (e) {
			session.phase = "Recovery unavailable: " + e.message;
		}
		draw();
	}
	async function call(name, payload) {
		if (
			!session?.callbacks[name] ||
			!session.caps[name === "action" ? "actions" : name]
		)
			throw Error("Host operation unavailable: " + name);
		if (pending.size >= 8) throw Error("Too many pending host operations");
		const current = session,
			controller = new AbortController();
		pending.add(controller);
		const timeout = setTimeout(() => controller.abort(), 30000);
		try {
			return await Promise.race([
				Promise.resolve(
					current.callbacks[name]({
						...payload,
						context: { ...current.context },
						signal: controller.signal,
					}),
				),
				new Promise((_, reject) =>
					controller.signal.addEventListener(
						"abort",
						() => reject(Error("Operation cancelled or timed out")),
						{ once: true },
					),
				),
			]).then((result) => {
				if (session !== current) throw Error("Host scope changed");
				return result;
			});
		} finally {
			clearTimeout(timeout);
			pending.delete(controller);
		}
	}
	function discardAllowed() {
		return !session?.dirty || window.confirm("Discard unsaved Studio changes?");
	}
	function validateMount(options) {
		if (options.protocol !== 1) throw Error("Unsupported Studio host protocol");
		const context = {};
		for (const k of ["app", "runtime", "project", "author"])
			context[k] = id(options.context?.[k]);
		const caps = {
			save: false,
			preview: false,
			apply: false,
			review: false,
			handlers: false,
			actions: false,
			nativeTools: [],
			...(options.capabilities || {}),
		};
		const catalog = plain(options.catalog || []),
			providers = plain(options.providers || []),
			actions = plain(options.actions || []);
		if (catalog.length > 200 || providers.length > 200 || actions.length > 100)
			throw Error("Catalog exceeds limit");
		for (const c of catalog) {
			id(c.component);
			if (!Number.isInteger(c.componentVersion) || c.componentVersion < 1)
				throw Error("Invalid component version");
			c.propsSchema = c.propsSchema || { type: "object", properties: {} };
			c.providers = c.providers || [];
		}
		for (const p of providers) {
			id(p.id);
			if (p.readOnly !== true)
				throw Error("Provider must explicitly be read-only");
			p.paramsSchema = p.paramsSchema || { type: "object", properties: {} };
		}
		for (const a of actions) {
			id(a.id);
			a.paramsSchema = a.paramsSchema || { type: "object", properties: {} };
		}
		if (!Number.isInteger(options.revision) || options.revision < 0)
			throw Error("Invalid server revision");
		const reviewed = validateImportData(options.project);
		if (!reviewed.ok || reviewed.type !== "project")
			throw Error("Invalid host project");
		const locked = [];
		if (Array.isArray(options.editableRegions)) {
			for (const page of reviewed.data.pages)
				page.sections.forEach((sec, i) => {
					const key = sec.customId || String(i);
					if (!options.editableRegions.includes(key))
						locked.push({ page: page.id, key, value: JSON.stringify(sec) });
				});
		}
		return {
			context,
			caps,
			catalog,
			providers,
			actions,
			locked,
			project: reviewed.data,
		};
	}
	function invalidate() {
		for (const c of pending) c.abort();
		pending.clear();
		if (session?.preview) session.preview.remove();
		if (session) {
			session.preview = null;
			session.identity = null;
			session.reads.clear();
		}
	}
	const api = {
		protocol: 1,
		hasComponents(project) {
			let found = false;
			visit(project, (b) => {
				if (b.hostComponent) found = true;
			});
			return found;
		},
		get active() {
			return !!session;
		},
		changed,
		status,
		snapshot,
		mount(options) {
			const valid = validateMount(options);
			if (!discardAllowed()) throw Error("Navigation cancelled");
			invalidate();
			session = {
				...valid,
				callbacks: options.callbacks || {},
				revision: options.revision,
				appliedRevision: null,
				dirty: false,
				phase: "Loading",
				edit: 0,
				identity: null,
				reads: new Map(),
				saved: "",
			};
			loading = true;
			try {
				loadServerProject(valid.project);
				session.saved = signature();
				session.phase = "Saved";
			} finally {
				loading = false;
			}
			let bar = document.getElementById("ss-embedded-bar");
			if (!bar) {
				bar = document.createElement("div");
				bar.id = "ss-embedded-bar";
				bar.style.cssText =
					"display:flex;flex-wrap:wrap;gap:8px;padding:8px;align-items:center";
				document.body.prepend(bar);
			}
			draw();
			return status();
		},
		dispose() {
			if (!discardAllowed()) return false;
			invalidate();
			session = null;
			document.getElementById("ss-embedded-bar")?.remove();
			return true;
		},
		recover() {
			if (!session) throw Error("No embedded host");
			const saved = JSON.parse(localStorage.getItem(recoveryKey()) || "null");
			if (!saved) return false;
			if (!window.confirm("Restore browser recovery as an unsaved draft?"))
				return false;
			loading = true;
			try {
				loadServerProject(saved.project);
			} finally {
				loading = false;
			}
			changed();
			return true;
		},
		async save() {
			if (!session) throw Error("No embedded host");
			if (session.saving) throw Error("Save already in progress");
			const project = snapshot(),
				issues = check(project);
			if (issues.length) throw Error(issues.join("; "));
			const current = session,
				edit = current.edit;
			current.saving = true;
			current.phase = "saving";
			draw();
			try {
				const r = await call("save", {
					project,
					expectedRevision: current.revision,
				});
				if (
					!r ||
					r.saved !== true ||
					!Number.isInteger(r.revision) ||
					r.revision <= current.revision
				)
					throw Error(
						r?.conflict
							? "Revision conflict; draft retained"
							: "Server did not acknowledge a new saved revision",
					);
				current.revision = r.revision;
				current.saved = JSON.stringify(project);
				current.dirty = signature() !== current.saved;
				current.phase = current.dirty ? "Editing" : "Saved";
				if (!current.dirty)
					try {
						localStorage.removeItem(recoveryKey());
					} catch (_) {}
				return status();
			} catch (e) {
				if (session === current) current.phase = e.message;
				throw e;
			} finally {
				current.saving = false;
				draw();
			}
		},
		async apply() {
			if (!session || session.dirty)
				throw Error("Save the draft before applying");
			const issues = check(snapshot());
			if (issues.length) throw Error(issues.join("; "));
			const current = session,
				revision = current.revision;
			const r = await call("apply", { revision });
			if (r?.applied !== true || r.revision !== revision)
				throw Error("Apply was not acknowledged");
			current.appliedRevision = revision;
			draw();
			return r;
		},
		async review() {
			if (
				!session ||
				session.dirty ||
				session.appliedRevision !== session.revision
			)
				throw Error("Apply the saved revision before requesting review");
			return call("review", { revision: session.revision });
		},
		async preview() {
			if (!session || session.dirty)
				throw Error("Save the draft before previewing");
			const r = await call("preview", { revision: session.revision });
			if (r?.renderer) {
				api.connectRenderer(r.renderer);
				if (r.identity) api.setIdentity(r.identity);
			}
			return r;
		},
		insert(name) {
			if (!session) throw Error("No embedded host");
			const c = session.catalog.find((c) => c.component === name);
			if (!c) throw Error("Choose an approved component");
			if (state.sel?.kind !== "section")
				throw Error("Select an editable section first");
			const sec = state.page.sections[state.sel.si];
			if (sec.applicationOwned) throw Error("Application-owned region");
			const record = component({
				id: "component-" + Date.now() + "-" + ++serial,
				type: "host-component",
				adapter: "qbix",
				component: c.component,
				componentVersion: c.componentVersion,
				props: c.defaults || {},
			});
			sec.blocks.push({ role: "content", hostComponent: record, content: "" });
			renderAll();
			save();
		},
		update(si, bi, props, binding) {
			const b = state.page.sections[si]?.blocks[bi];
			if (!b?.hostComponent) throw Error("No host component selected");
			b.hostComponent = component({
				...b.hostComponent,
				props,
				...(binding ? { binding } : {}),
			});
			renderAll();
			save();
		},
		placeholder(record) {
			let ok = true;
			try {
				if (!session) throw Error();
				component(record);
			} catch (_) {
				ok = false;
			}
			return (
				'<div role="note" style="padding:16px;border:1px dashed currentColor"><strong>' +
				StudioSecurity.text(record.component || "Unknown component") +
				"</strong><p>" +
				(ok
					? "Qbix component · connected data stays outside the project."
					: "Unsupported component/version · definition preserved; compatible host required.") +
				"</p></div>"
			);
		},
		async read(record) {
			if (session) {
				const now = Date.now();
				if (!session.readBudget || now - session.readBudget.start > 60000)
					session.readBudget = { start: now, count: 0 };
				if (++session.readBudget.count > 120)
					throw Error("Preview read rate exceeded");
			}
			if (!session?.identity) throw Error("Connect the application user first");
			const c = component(record);
			if (!c.binding) throw Error("No provider binding");
			const result = await call("read", {
				component: c.component,
				provider: c.binding.provider,
				params: c.binding.params,
				identityVersion: session.identity.version,
			});
			const provider = session.providers.find(
				(p) => p.id === c.binding.provider,
			);
			if (!provider.resultSchema)
				throw Error("Provider response schema required");
			const value = typed(result?.data, provider.resultSchema);
			if (JSON.stringify(value).length > 65536)
				throw Error("Provider response exceeds limit");
			return value;
		},
		setIdentity(identity) {
			if (!session) throw Error("No embedded host");
			for (const c of pending) c.abort();
			pending.clear();
			session.reads.clear();
			if (session.identity && session.preview) {
				session.preview.remove();
				session.preview = null;
			}
			if (identity) {
				if (
					!["anonymous", "authenticated", "sample"].includes(identity.mode) ||
					typeof identity.version !== "string"
				)
					throw Error("Invalid application identity");
				session.identity = {
					mode: identity.mode,
					label: String(identity.label || identity.mode).slice(0, 200),
					version: identity.version.slice(0, 200),
				};
			}
			draw();
		},
		async action(name, params) {
			if (!session?.identity || !session.caps.actions)
				throw Error("Application actions unavailable");
			const a = session.actions.find((a) => a.id === name);
			if (!a) throw Error("Unknown action");
			if (
				!window.confirm(
					"Run " +
						name +
						" as " +
						session.identity.label +
						"? This external effect cannot be rewound.",
				)
			)
				throw Error("Action cancelled");
			return call("action", {
				action: name,
				params: typed(params, a.paramsSchema),
				identityVersion: session.identity.version,
				idempotencyKey: crypto.randomUUID(),
			});
		},
		connectRenderer({ url, origin, readOnly }) {
			if (readOnly !== true)
				throw Error("An approved read-only renderer is required");
			if (!session) throw Error("No embedded host");
			const u = new URL(url);
			if (
				u.origin !== origin ||
				u.protocol !== "https:" ||
				origin === location.origin ||
				u.username ||
				u.password
			)
				throw Error("Renderer requires a distinct exact HTTPS origin");
			if (!(session.caps.rendererOrigins || []).includes(origin))
				throw Error("Renderer origin not granted");
			invalidate();
			const f = document.createElement("iframe");
			f.title = "Connected application preview";
			f.sandbox = "allow-scripts allow-same-origin";
			f.referrerPolicy = "no-referrer";
			f.src = u.href;
			f.style.cssText = "width:100%;height:70vh;border:0";
			session.preview = f;
			document.body.append(f);
			session.channel = { origin, nonce: crypto.randomUUID() };
			f.onload = () => {
				if (session?.preview === f)
					f.contentWindow.postMessage(
						{
							protocol: 1,
							type: "initialize",
							nonce: session.channel.nonce,
							runtime: session.context.runtime,
							mode: "read-only",
							components: (() => {
								const list = [];
								visit(snapshot(), (b) => {
									if (b.hostComponent) list.push(component(b.hostComponent));
								});
								return list;
							})(),
						},
						origin,
					);
			};
			return f;
		},
	};
	window.addEventListener("message", (event) => {
		const s = session,
			m = event.data;
		if (
			!s?.preview ||
			event.source !== s.preview.contentWindow ||
			event.origin !== s.channel.origin ||
			!m ||
			m.protocol !== 1 ||
			m.nonce !== s.channel.nonce ||
			m.runtime !== s.context.runtime
		)
			return; // Renderer cannot invoke management callbacks.
		if (
			m.type === "read" &&
			typeof m.requestId === "string" &&
			m.requestId.length < 100 &&
			typeof m.componentId === "string" && ids.test(m.componentId)
		) {
			let record;
			visit(snapshot(), (b) => {
				if (b.hostComponent?.id === m.componentId) record = b.hostComponent;
			});
			if (!record) return;
			api.read(record).then(
				(data) => {
					if (session === s && s.preview)
						s.preview.contentWindow.postMessage(
							{
								protocol: 1,
								type: "result",
								nonce: s.channel.nonce,
								runtime: s.context.runtime,
								requestId: m.requestId,
								data,
							},
							s.channel.origin,
						);
				},
				() => {
					if (session === s && s.preview)
						s.preview.contentWindow.postMessage(
							{
								protocol: 1,
								type: "error",
								nonce: s.channel.nonce,
								runtime: s.context.runtime,
								requestId: m.requestId,
								error: "Provider unavailable",
							},
							s.channel.origin,
						);
				},
			);
		}
	});
	window.addEventListener("beforeunload", (e) => {
		if (session?.dirty) {
			e.preventDefault();
			e.returnValue = "";
		}
	});
	const originalProps = renderProps;
	renderProps = function () {
		originalProps();
		if (!session || state.sel?.kind !== "block") return;
		const { si, bi } = state.sel,
			b = state.page.sections[si]?.blocks[bi];
		if (!b?.hostComponent) return;
		const c = session.catalog.find(
			(c) =>
				c.component === b.hostComponent.component &&
				c.componentVersion === b.hostComponent.componentVersion,
		);
		if (!c) return;
		const panel = document.createElement("fieldset");
		const legend = document.createElement("legend");
		legend.textContent = "Qbix component properties";
		panel.append(legend);
		for (const [key, schema] of Object.entries(
			c.propsSchema.properties || {},
		)) {
			const label = document.createElement("label");
			label.style.cssText = "display:block;margin:8px 0";
			label.textContent = key;
			let input = document.createElement(schema.enum ? "select" : "input");
			input.style.cssText = "width:100%;min-height:44px";
			if (schema.enum)
				for (const v of schema.enum)
					input.append(new Option(String(v), String(v)));
			else
				input.type =
					schema.type === "boolean"
						? "checkbox"
						: ["number", "integer"].includes(schema.type)
							? "number"
							: "text";
			input.value = b.hostComponent.props[key] ?? "";
			input.checked = !!b.hostComponent.props[key];
			input.onchange = () => {
				try {
					let value =
						input.type === "checkbox"
							? input.checked
							: input.type === "number"
								? Number(input.value)
								: input.value;
					if (schema.enum)
						value = schema.enum.find((v) => String(v) === input.value);
					api.update(
						si,
						bi,
						{ ...b.hostComponent.props, [key]: value },
						b.hostComponent.binding,
					);
				} catch (e) {
					showToast(e.message, "err");
					renderProps();
				}
			};
			label.append(input);
			panel.append(label);
		}
		const provider = document.createElement("select");
		provider.setAttribute("aria-label", "Approved data provider");
		provider.style.minHeight = "44px";
		provider.append(new Option("No live binding", ""));
		for (const name of c.providers) provider.append(new Option(name, name));
		provider.value = b.hostComponent.binding?.provider || "";
		provider.onchange = () => {
			try {
				const record = { ...b.hostComponent };
				if (provider.value)
					record.binding = { provider: provider.value, params: {} };
				else delete record.binding;
				b.hostComponent = component(record);
				renderAll();
				save();
			} catch (e) {
				showToast(e.message, "err");
				renderProps();
			}
		};
		panel.append(provider);
		if (b.hostComponent.binding) {
			const params = document.createElement("textarea");
			params.setAttribute("aria-label", "Provider parameters JSON");
			params.value = JSON.stringify(b.hostComponent.binding.params);
			params.onchange = () => {
				try {
					api.update(si, bi, b.hostComponent.props, {
						provider: provider.value,
						params: JSON.parse(params.value),
					});
				} catch (e) {
					showToast(e.message, "err");
					renderProps();
				}
			};
			panel.append(params);
		}
		document.getElementById("props-content").append(panel);
	};
	for (const name of [
		"openCodeEditor",
		"openCodeEditorSection",
		"openCodeEditorPage",
	]) {
		const original = SS[name];
		if (original)
			SS[name] = function (...args) {
				if (session && !session.caps.handlers) {
					showToast("This host does not support executable handlers.", "err");
					return;
				}
				return original.apply(this, args);
			};
	}
	const previousPageSelection = SS.switchProjectTab;
	SS.switchProjectTab = function (...args) {
		const result = previousPageSelection.apply(this, args);
		if (session && typeof session.callbacks.pageSelected === "function")
			session.callbacks.pageSelected({
				context: { ...session.context },
				pageId: getServerActivePageId(),
			});
		return result;
	};
	window.StudioEmbedded = Object.freeze(api);
})();
