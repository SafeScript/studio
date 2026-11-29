/* Website captures are data. Imported code never runs in the Studio origin. */
const createPurifier = require("dompurify");
const devices = Object.freeze([
	{ device: "desktop", width: 1440, height: 1000 },
	{ device: "tablet", width: 820, height: 1180 },
	{ device: "mobile", width: 390, height: 844 },
]);
const properties =
	"display color background-color background-image font-family font-size font-weight font-style line-height letter-spacing text-align text-decoration text-transform white-space word-break overflow-wrap padding-top padding-right padding-bottom padding-left margin-top margin-right margin-bottom margin-left border-top border-right border-bottom border-left border-radius box-shadow opacity max-width min-height aspect-ratio object-fit object-position vertical-align list-style-type list-style-position grid-column grid-row grid-template-areas align-self justify-self align-items justify-items align-content justify-content row-gap column-gap".split(
		" ",
	);
const containers = new Set([
	"BODY",
	"MAIN",
	"DIV",
	"SECTION",
	"ARTICLE",
	"ASIDE",
	"HEADER",
	"FOOTER",
	"NAV",
]);
const maxHTML = 4 * 1024 * 1024;
function sourceURL(value) {
	if (!value) return "";
	const u = new URL(value);
	if (!["https:", "http:"].includes(u.protocol) || u.username || u.password)
		throw new Error("Use an HTTP(S) source URL without credentials.");
	return u.href;
}
module.exports = function createImporter(security) {
	const purifier = createPurifier(window);
	let sequence = 0;
	function absolute(value, base, navigation) {
		if (!value) return "";
		if (!base && !/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(value)) return "";
		try {
			return security.url(
				new URL(value, base || "https://import.invalid/").href,
				navigation ? "navigation" : "image",
			);
		} catch (_) {
			return "";
		}
	}
	async function inspect(capture, spec, report, tools, prefix) {
		if (
			typeof capture.html !== "string" ||
			capture.html.length > maxHTML ||
			new TextEncoder().encode(capture.html).length > maxHTML
		)
			throw new Error("Each capture must contain at most 4 MiB of HTML.");
		const base = sourceURL(capture.url || report.url);
		const original = new DOMParser().parseFromString(capture.html, "text/html");
		if (original.querySelectorAll("*").length > 12000)
			throw new Error(
				"Capture exceeds 12,000 elements. Split the source into smaller pages.",
			);
		const styles =
			Array.from(original.querySelectorAll("style"))
				.map((s) => s.textContent)
				.join("\n") +
			"\n" +
			(typeof capture.cssText === "string" ? capture.cssText : "");
		if (styles.length > maxHTML)
			throw new Error("Capture styles exceed 4 MiB.");
		if (!base && original.querySelector("[src],[href]"))
			report.warnings.add(
				"No original URL supplied; relative resource URLs cannot be resolved.",
			);
		if (/url\(/i.test(styles))
			report.warnings.add(
				"CSS background images are omitted by the resource policy; recreate approved images in Studio.",
			);
		for (const input of original.querySelectorAll(
			"input[type=hidden],input[type=password]",
		))
			input.remove();
		const external = original.querySelectorAll('link[rel="stylesheet"]').length;
		const scripts = original.querySelectorAll("script").length;
		if (external && !capture.computed)
			report.warnings.add(
				"External stylesheets were not fetched. Supply a browser capture for their computed styles.",
			);
		if (scripts)
			report.warnings.add(
				"Source scripts are not imported; interactive behavior needs Studio handlers.",
			);
		if (original.querySelector("iframe,object,embed,canvas"))
			report.warnings.add(
				"Embedded frames, plug-ins and canvas drawings require manual replacement.",
			);
		if (original.querySelector("img") && !capture.computed)
			report.warnings.add(
				"Images are not loaded during local analysis; intrinsic sizes may need review.",
			);
		if (styles.includes("::before") || styles.includes("::after"))
			report.warnings.add(
				"Generated pseudo-element content may need manual recreation.",
			);
		const imageChoices = new Map();
		Array.from(original.querySelectorAll("img")).forEach((img, i) => {
			const key = "img" + i;
			img.setAttribute("data-import-image", key);
			imageChoices.set(key, {
				srcset: img.getAttribute("srcset"),
				sources: Array.from(
					img.closest("picture")?.querySelectorAll("source") || [],
				).map((s) => ({ media: s.media, type: s.type, srcset: s.srcset })),
			});
		});
		// Sanitize before attaching anything. All network-bearing attributes are kept only in memory.
		const safe = purifier.sanitize(original.body.outerHTML, {
			RETURN_DOM: true,
			WHOLE_DOCUMENT: false,
			FORBID_TAGS: [
				"script",
				"style",
				"link",
				"meta",
				"base",
				"iframe",
				"object",
				"embed",
				"audio",
				"video",
				"source",
				"track",
				"template",
			],
			FORBID_ATTR: ["srcdoc", "autofocus", "autoplay", "is"],
		});
		const resources = new WeakMap();
		for (const el of safe.querySelectorAll("*")) {
			const saved = {};
			for (const attr of Array.from(el.attributes)) {
				if (
					/^(src|srcset|href|poster|action|formaction|xlink:href)$/i.test(
						attr.name,
					)
				) {
					saved[attr.name] = attr.value;
					el.removeAttribute(attr.name);
				}
				if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
			}
			resources.set(el, saved);
		}
		const frame = document.createElement("iframe");
		frame.title = "Isolated import analysis";
		frame.setAttribute("sandbox", "allow-same-origin");
		frame.setAttribute("aria-hidden", "true");
		frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${spec.width}px;height:${spec.height}px;visibility:hidden;pointer-events:none;border:0`;
		const ready = new Promise((resolve, reject) => {
			frame.onload = resolve;
			frame.onerror = () =>
				reject(new Error("Could not open isolated analysis frame."));
		});
		frame.srcdoc =
			'<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; img-src &#39;none&#39;; form-action &#39;none&#39;; base-uri &#39;none&#39;"><body></body>';
		document.body.appendChild(frame);
		try {
			await ready;
			const doc = frame.contentDocument;
			const style = doc.createElement("style");
			style.textContent = styles;
			doc.head.appendChild(style);
			for (const attr of Array.from(original.body.attributes))
				if (["style", "class", "dir", "lang"].includes(attr.name))
					doc.body.setAttribute(attr.name, attr.value);
			if (original.body.hasAttribute("data-import-key"))
				doc.body.setAttribute(
					"data-import-key",
					original.body.getAttribute("data-import-key"),
				);
			// Adopt nodes rather than serialize them: no second HTML parse or resource activation.
			while (safe.firstChild) doc.body.appendChild(safe.firstChild);
			const view = frame.contentWindow;
			for (const img of doc.querySelectorAll("img[data-import-image]")) {
				const choice = imageChoices.get(img.getAttribute("data-import-image"));
				const source = choice.sources.find(
					(s) =>
						(!s.media || view.matchMedia(s.media).matches) &&
						(!s.type || /^image\/(?:avif|webp|png|jpeg|gif)$/.test(s.type)),
				);
				const set = source?.srcset || choice.srcset;
				if (set && !capture.computed) {
					const candidates = set
						.split(",")
						.map((s) => {
							const m = s.trim().match(/^(\S+)(?:\s+(\d+(?:\.\d+)?)(w|x))?$/);
							return m
								? { url: m[1], size: Number(m[2] || 1), unit: m[3] || "x" }
								: null;
						})
						.filter(Boolean);
					const target = img.getBoundingClientRect().width || spec.width;
					candidates.sort(
						(a, b) =>
							(a.unit === "w" ? a.size : a.size * target) -
							(b.unit === "w" ? b.size : b.size * target),
					);
					const selected =
						candidates.find(
							(c) => (c.unit === "w" ? c.size : c.size * target) >= target,
						) || candidates[candidates.length - 1];
					if (selected) resources.get(img).src = selected.url;
				}
			}

			const paths = new WeakMap();
			function index(el, path, depth = 0) {
				if (depth > 64) throw new Error("Source nesting exceeds 64 levels.");
				paths.set(el, path);
				Array.from(el.children).forEach((c, i) =>
					index(c, path ? path + "." + i : String(i), depth + 1),
				);
			}
			index(doc.body, "");
			const supplied =
				capture.computed && typeof capture.computed === "object"
					? capture.computed
					: null;
			function measured(el) {
				const local = view.getComputedStyle(el),
					entry =
						supplied &&
						Object.prototype.hasOwnProperty.call(
							supplied,
							el.getAttribute("data-import-key") || paths.get(el),
						)
							? supplied[el.getAttribute("data-import-key") || paths.get(el)]
							: null;
				return {
					get: (p) =>
						entry && typeof entry.style?.[p] === "string"
							? entry.style[p]
							: local.getPropertyValue(p),
					rect:
						entry &&
						entry.rect &&
						Number.isFinite(entry.rect.width) &&
						Number.isFinite(entry.rect.top)
							? entry.rect
							: el.getBoundingClientRect(),
				};
			}
			function css(el, leaf) {
				const m = measured(el),
					out = [];
				for (const prop of properties) {
					if (!leaf && prop === "display") continue;
					const val = m.get(prop);
					if (val && !(prop === "background-image" && /url\(/i.test(val)))
						out.push(prop + ":" + val);
				}
				if (["fixed", "sticky", "absolute"].includes(m.get("position")))
					report.warnings.add(
						"Positioned elements are converted to normal flow; review overlays and sticky navigation.",
					);
				return security.css(out.join(";")) + "box-sizing:border-box;";
			}
			function visible(el) {
				const m = measured(el);
				return (
					m.get("display") !== "none" &&
					m.get("visibility") !== "hidden" &&
					!el.hidden
				);
			}
			function leafHTML(el) {
				function copy(node, depth) {
					if (depth > 32) throw new Error("Source nesting exceeds 32 levels.");
					if (node.nodeType === 3) return doc.createTextNode(node.textContent);
					if (node.nodeType !== 1 || !visible(node))
						return doc.createTextNode("");
					const clone = node.cloneNode(false),
						r = resources.get(node) || {};
					clone.removeAttribute("data-import-key");
					clone.removeAttribute("data-import-image");
					clone.setAttribute("style", css(node, true));
					if (node.tagName === "IMG") {
						const width = measured(node).rect.width;
						if (width > 0) {
							clone.style.width = width + "px";
							clone.style.maxWidth = "100%";
							clone.style.height = "auto";
						}
					}
					for (const name of ["src", "href", "poster", "cite", "xlink:href"]) {
						const raw = r[name] || node.getAttribute(name);
						if (raw) {
							const url = absolute(raw, base, name.includes("href"));
							if (url) clone.setAttribute(name, url);
						}
					}
					if (r.srcset)
						report.warnings.add(
							"Responsive image candidates are reduced to the captured or fallback image.",
						);
					for (const child of node.childNodes)
						clone.appendChild(copy(child, depth + 1));
					return clone;
				}
				const box = doc.createElement("div");
				box.appendChild(copy(el, 0));
				return security.html(box.innerHTML);
			}
			function canNest(el) {
				if (!containers.has(el.tagName) || !el.children.length) return false;
				if (
					Array.from(el.childNodes).some(
						(n) => n.nodeType === 3 && n.textContent.trim(),
					)
				)
					return false;
				const display = measured(el).get("display");
				return (
					/grid|flex/.test(display) ||
					!Array.from(el.children)
						.filter(visible)
						.some((c) => /^inline/.test(measured(c).get("display")))
				);
			}
			function section(el, depth) {
				if (depth > 12)
					throw new Error(
						"Nested layout exceeds 12 levels. Split this page into smaller components.",
					);
				const m = measured(el),
					children = Array.from(el.children)
						.filter(visible)
						.sort(
							(a, b) =>
								(parseInt(measured(a).get("order")) || 0) -
								(parseInt(measured(b).get("order")) || 0),
						);
				if (
					m.get("display").includes("flex") &&
					/-reverse$/.test(m.get("flex-direction"))
				)
					children.reverse();
				let grid = "1fr";
				if (m.get("display").includes("grid")) {
					const tracks =
						m.get("grid-template-columns").match(/\d+(?:\.\d+)?px/g) || [];
					if (tracks.length > 1 && tracks.length <= 12) {
						const min = Math.max(1, Math.min(...tracks.map(parseFloat)));
						grid = tracks
							.map((t) => (parseFloat(t) / min).toFixed(4) + "fr")
							.join(" ");
					}
				} else if (
					m.get("display").includes("flex") &&
					!m.get("flex-direction").includes("column") &&
					children.length > 1
				) {
					const first = measured(children[0]).rect;
					const row =
						m.get("flex-wrap") === "nowrap"
							? children
							: children.filter((c) => {
									const r = measured(c).rect;
									return (
										r.top < first.top + first.height - 1 &&
										r.top + r.height > first.top + 1
									);
								});
					if (row.length > 1 && row.length <= 12) {
						const min = Math.max(
							1,
							Math.min(...row.map((c) => measured(c).rect.width)),
						);
						grid = row
							.map(
								(c) =>
									(Math.max(1, measured(c).rect.width) / min).toFixed(4) + "fr",
							)
							.join(" ");
					}
				}
				const blocks = children.length
					? children.map((c, i) => block(c, depth + 1, i))
					: [{ role: "content", tool: "", content: leafHTML(el) }];
				return {
					layoutKey: "text-full",
					desktopColumns: grid,
					mobileLayout: "desktop",
					padding: "0px",
					gap:
						m.get("row-gap") === "normal" ? "0px" : m.get("row-gap") || "0px",
					customCSS: css(el, false),
					customId: "Imported" + ++sequence,
					blocks,
				};
			}
			function block(el, depth, index) {
				if (canNest(el)) {
					const id = "_custom/import" + prefix + ++sequence,
						nested = section(el, depth);
					tools.push({
						id,
						kind: "nested-layout",
						name:
							(el.getAttribute("aria-label") ||
								el.id ||
								el.tagName.toLowerCase()) +
							" · " +
							spec.device,
						icon: "▦",
						cat: "custom",
						desc: "Imported nested layout. Select the block and choose Edit layout contents.",
						structure: { sections: [nested], handlers: {}, classStyles: {} },
					});
					return {
						role: "content",
						tool: id,
						customId: "Layout" + index,
						customCSS:
							"min-width:0;" +
							security.css(
								"grid-column:" +
									measured(el).get("grid-column") +
									";grid-row:" +
									measured(el).get("grid-row") +
									";",
							),
						content: null,
					};
				}
				return {
					role: /^H[1-6]$/.test(el.tagName)
						? "heading"
						: el.tagName === "IMG"
							? "media"
							: "content",
					tool: "",
					content: leafHTML(el),
					customId: "Content" + index,
					customCSS:
						"min-width:0;" +
						security.css(
							"grid-column:" +
								measured(el).get("grid-column") +
								";grid-row:" +
								measured(el).get("grid-row") +
								";",
						),
				};
			}
			// Preserve global header/footer and single-wrapper pages; never discard siblings of main.
			const candidates = Array.from(doc.body.childNodes).some(
				(n) => n.nodeType === 3 && n.textContent.trim(),
			)
				? [doc.body]
				: Array.from(doc.body.children).filter(visible);
			const sections = candidates.map((el, i) => {
				const sec = canNest(el)
					? section(el, 0)
					: {
							layoutKey: "text-full",
							padding: "0px",
							gap: "0px",
							mobileLayout: "desktop",
							blocks: [block(el, 0, i)],
						};
				sec.importDevices = [spec.device];
				sec.customId =
					spec.device.charAt(0).toUpperCase() +
					spec.device.slice(1) +
					(el.id || el.tagName.toLowerCase()).replace(/[^a-zA-Z0-9]/g, "") +
					(i + 1);
				sec.customCSS =
					css(doc.body, false) + "margin:0;" + (sec.customCSS || "");
				return sec;
			});
			return {
				sections,
				keys: candidates.map((el, i) => el.tagName + ":" + (el.id || i)),
				title: original.title,
				seo: {
					description:
						original.querySelector('meta[name="description"]')?.content || "",
				},
			};
		} finally {
			frame.remove();
		}
	}
	async function analyze(input) {
		const source = sourceURL(input.url || "");
		if (JSON.stringify(input).length > 16 * 1024 * 1024)
			throw new Error("Import bundle exceeds 16 MiB.");
		const report = {
			url: source,
			devices: [],
			warnings: new Set(),
			sections: 0,
			nestedLayouts: 0,
		};
		const provided = Array.isArray(input.captures) ? input.captures : [];
		if (
			provided.length > 3 ||
			new Set(provided.map((c) => c.device)).size !== provided.length ||
			provided.some((c) => !devices.some((d) => d.device === c.device))
		)
			throw new Error("Supply at most one capture for each device.");
		const desktop = provided.find((c) => c.device === "desktop") || {
			html: input.html,
			url: source,
		};
		if (typeof desktop.html !== "string" || !desktop.html.trim())
			throw new Error(
				"Supply desktop HTML or a desktop browser capture first.",
			);
		const captures = devices.map(
			(spec) =>
				provided.find((c) => c.device === spec.device) || {
					html: input[spec.device + "HTML"] || desktop.html,
					url: source || desktop.url,
					simulated: true,
				},
		);
		const tools = [],
			sections = [],
			sets = [];
		let title = "",
			seo = {};
		const prefix = Date.now().toString(36) + (++sequence).toString(36);
		for (let i = 0; i < devices.length; i++) {
			const capture = captures[i],
				spec = devices[i];
			const result = await inspect(capture, spec, report, tools, prefix);
			sections.push(...result.sections);
			sets.push(result);
			title = title || result.title;
			seo = i === 0 ? result.seo : seo;
			const separatelySupplied =
				provided.some((c) => c.device === spec.device) ||
				!!input[spec.device + "HTML"] ||
				spec.device === "desktop";
			report.devices.push({
				device: spec.device,
				width: spec.width,
				sections: result.sections.length,
				evidence:
					provided.some((c) => c.device === spec.device) &&
					capture.userAgent &&
					capture.viewport?.width === spec.width
						? "browser-capture"
						: separatelySupplied
							? "supplied-html"
							: "viewport-simulation",
				userAgent:
					typeof capture.userAgent === "string"
						? capture.userAgent.slice(0, 500)
						: "",
			});
		}
		if (!sections.length) throw new Error("No visible content detected.");
		// Share identical sections only when all captures agree on source order.
		// Different orders stay independent, so reconciliation cannot reorder source content.
		const lookup = new Map(tools.map((t) => [t.id, t]));
		function canonical(value) {
			if (Array.isArray(value)) return value.map(canonical);
			if (!value || typeof value !== "object") return value;
			const out = {};
			for (const key of Object.keys(value).sort()) {
				if (["customId", "importDevices"].includes(key)) continue;
				if (key === "tool" && lookup.has(value[key]))
					out.nested = canonical(lookup.get(value[key]).structure);
				else out[key] = canonical(value[key]);
			}
			return out;
		}
		const aligned = sets.every(
			(s) => JSON.stringify(s.keys) === JSON.stringify(sets[0].keys),
		);
		let reconciled = sections;
		if (aligned) {
			reconciled = [];
			for (let i = 0; i < sets[0].sections.length; i++) {
				const seen = new Map();
				for (const set of sets) {
					const sec = set.sections[i],
						signature = JSON.stringify(canonical(sec));
					if (seen.has(signature)) {
						const shared = seen.get(signature);
						shared.importDevices.push(...sec.importDevices);
						shared.customId = shared.customId.replace(
							/^(Desktop|Tablet|Mobile)/,
							"Shared",
						);
					} else {
						seen.set(signature, sec);
						reconciled.push(sec);
					}
				}
			}
		}
		const reachable = new Set();
		function visit(sections) {
			for (const sec of sections)
				for (const block of sec.blocks || []) {
					if (block.tool === "") delete block.tool;
					if (lookup.has(block.tool) && !reachable.has(block.tool)) {
						reachable.add(block.tool);
						visit(lookup.get(block.tool).structure.sections);
					}
				}
		}
		visit(reconciled);
		const usedTools = tools.filter((t) => reachable.has(t.id));
		report.reconciliation = {
			alignedSourceOrder: aligned,
			sharedSections: reconciled.filter((s) => s.importDevices.length > 1)
				.length,
			deviceSpecificSections: reconciled.filter(
				(s) => s.importDevices.length === 1,
			).length,
		};
		report.sections = reconciled.length;
		report.nestedLayouts = usedTools.length;
		if (report.devices.some((d) => d.evidence === "viewport-simulation"))
			report.warnings.add(
				"Missing device responses use desktop HTML at that viewport; server-side mobile differences are unverified.",
			);
		report.warnings.add(
			"Layouts are sampled at three widths; exports use phone below 768px, tablet below 1024px, and desktop above. Review intermediate widths.",
		);
		report.warnings.add(
			"Shared identical sections update together; different device variants are independently editable. Review all three previews before publishing.",
		);
		return security.model({
			title: title || "Imported page",
			seo,
			sections: reconciled,
			customTools: usedTools,
			importReport: { ...report, warnings: Array.from(report.warnings) },
		});
	}
	return Object.freeze({ analyze, devices, sourceURL });
};

module.exports.captureProperties = properties.concat([
	"grid-template-columns",
	"grid-template-rows",
	"flex-direction",
	"flex-wrap",
	"position",
	"visibility",
	"order",
]);
