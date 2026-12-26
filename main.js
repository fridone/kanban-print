/*
 * Kanban Print: prints boards made with the Kanban plugin with their columns side by side.
 *
 * How it works:
 *   1. parseBoard   reads the board note into columns and cards.
 *   2. renderBoard  lets Obsidian turn each card's Markdown into normal page content.
 *   3. layoutBoard  places the cards on fixed-size pages inside a preview frame.
 *   4. openPrintWindow copies the finished pages to a hidden window, which is printed or saved as a PDF with the
 *      paper size and direction chosen in the preview. (Printing the frame directly would lose the direction.)
 *
 * The board note is never changed. The plugin sends nothing anywhere; a card that shows a picture from a website
 * loads that picture from the website, as Obsidian itself does.
 */
'use strict';

const { Component, MarkdownRenderer, Modal, Notice, Plugin, Setting, TextFileView } = require('obsidian');

const PAPER = { A4: [210, 297], Letter: [215.9, 279.4], A3: [297, 420] };
const MARGIN_MM = 10;
const MIN_COLUMN_MM = 48;

const DEFAULTS = {
	paper: 'A4',
	landscape: true,
	columnsPerPage: 0, // 0 means automatic
	textSize: 10,
	blackAndWhite: false,
	tickBoxes: false,
	showTitle: true,
};

/* ---------- 1. Read the board ---------- */

/** Turns the text of a Kanban note into { columns: [{ title, complete, cards: [{ text, done }] }], settings }. */
function parseBoard(source) {
	let body = source.replace(/\r\n?/g, '\n').replace(/^\uFEFF?---\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '');
	let settings = {};
	const block = body.match(/\n?%% kanban:settings\s*\n```[^\n]*\n([\s\S]*?)\n```\s*\n?%%/);
	if (block) {
		try {
			settings = JSON.parse(block[1]);
		} catch (e) {
			settings = {};
		}
		body = body.slice(0, block.index) + body.slice(block.index + block[0].length);
	}

	const columns = [];
	let column = null;
	let card = null;
	for (const line of body.split('\n')) {
		if (/^\*\*\*\s*$/.test(line)) break; // everything after this line is the board's archive
		const heading = line.match(/^##\s+(.*)$/);
		const item = line.match(/^[-*+] (?:\[(.)\] ?)?(.*)$/);
		if (heading) {
			column = { title: heading[1].replace(/\s*\(\d+\)\s*$/, '').trim(), complete: false, cards: [] };
			columns.push(column);
			card = null;
		} else if (!column) {
			continue;
		} else if (item) {
			card = { lines: [item[2]], done: !!item[1] && item[1] !== ' ' };
			column.cards.push(card);
		} else if (card && (/^(\t| {2,})/.test(line) || line.trim() === '')) {
			card.lines.push(line.replace(/^(\t| {1,4})/, ''));
		} else if (/^\*\*Complete\*\*\s*$/.test(line)) {
			column.complete = true;
		} else if (card && line.trim() !== '') {
			card.lines.push(line);
		}
	}
	for (const c of columns) {
		c.cards = c.cards.map((x) => ({ text: tidyCard(x.lines.join('\n')), done: x.done }));
	}
	return { columns, settings };
}

/** Shows Kanban dates and times as plain text and removes hidden block ids. Code is left alone. */
function tidyCard(text) {
	return text
		.trim()
		.split(/(```[\s\S]*?```|`[^`\n]*`)/)
		.map((part, i) =>
			i % 2
				? part
				: part
						.replace(/(^|\s)@{1,2}\{([^}\n]+)\}/gm, '$1$2')
						.replace(/@(\[\[[^\]\n]+\]\])/g, '$1')
						.replace(/[ \t]+\^[A-Za-z0-9-]+[ \t]*$/, ''),
		)
		.join('');
}

/* ---------- 2. Turn Markdown into page content ---------- */

async function renderMarkdown(app, text, path, component, host) {
	const el = host.createDiv();
	await MarkdownRenderer.render(app, text, el, path, component);
	return el;
}

async function waitForImages(host) {
	await new Promise((done) => window.setTimeout(done, 50));
	const waiting = Array.from(host.querySelectorAll('img')).filter((img) => !img.complete);
	const loaded = waiting.map(
		(img) =>
			new Promise((done) => {
				img.addEventListener('load', done, { once: true });
				img.addEventListener('error', done, { once: true });
			}),
	);
	await Promise.race([Promise.all(loaded), new Promise((done) => window.setTimeout(done, 5000))]);
}

async function renderBoard(app, board, path, component, host) {
	const columns = [];
	for (const column of board.columns) {
		const title = await renderMarkdown(app, column.title || 'Untitled', path, component, host);
		const cards = [];
		for (const card of column.cards) {
			cards.push({ el: await renderMarkdown(app, card.text, path, component, host), done: card.done });
		}
		columns.push({ title, cards, count: column.cards.length });
	}
	await waitForImages(host);
	// Ticks are kept as a state, not in the HTML, so write them down before copying.
	host.querySelectorAll('input[type="checkbox"]').forEach((box) => box.toggleAttribute('checked', box.checked));
	host.querySelectorAll('.copy-code-button, .collapse-indicator, .markdown-embed-link').forEach((el) => el.remove());
	return columns;
}

/* ---------- 3. Lay the cards out on pages ---------- */

function pageCss(o, width, height, font) {
	const ink = o.blackAndWhite ? '#000' : '#1f2328';
	const line = o.blackAndWhite ? '#000' : '#c9ced6';
	const columnFill = o.blackAndWhite ? '#fff' : '#f3f4f6';
	const accent = o.blackAndWhite ? '#000' : '#5b4bb7';
	return `
@page { size: ${width}mm ${height}mm; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { background: #d7d9dd; color: ${ink}; font: ${o.textSize}pt/1.35 ${font}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { position: relative; width: ${width}mm; height: ${height}mm; padding: ${MARGIN_MM}mm; margin: 6mm auto; background: #fff; overflow: hidden; display: flex; flex-direction: column; box-shadow: 0 1px 6px rgba(0,0,0,.25); }
.board-title { flex: none; font-size: 1.5em; font-weight: 700; line-height: 1.2; margin: 0 0 3mm; overflow-wrap: anywhere; }
.columns { flex: 1 1 0; min-height: 0; display: flex; gap: 3mm; align-items: flex-start; }
.gap { flex: 0 0 auto; }
.column { flex: 0 0 auto; background: ${columnFill}; border: .3mm solid ${line}; border-radius: 1.5mm; padding: 2mm; max-height: 100%; }
.column-title { font-weight: 700; font-size: 1.1em; margin-bottom: 2mm; overflow-wrap: anywhere; }
.column-title .count { font-weight: 400; margin-left: 1.5mm; opacity: .7; }
.card { background: #fff; border: .3mm solid ${line}; border-radius: 1.2mm; padding: 1.8mm 2mm; margin-bottom: 1.6mm; display: flex; gap: 1.8mm; overflow-wrap: anywhere; }
.card:last-child { margin-bottom: 0; }
.card-text { flex: 1 1 0; min-width: 0; }
.card.done > .card-text { ${o.blackAndWhite ? '' : 'color: #6b7280;'} }
.tick { flex: none; width: 3.4mm; height: 3.4mm; margin-top: .45mm; border: .35mm solid ${ink}; border-radius: .6mm; font-size: 3mm; line-height: 2.7mm; text-align: center; }
.footer { position: absolute; right: ${MARGIN_MM}mm; bottom: 4mm; font-size: 8pt; opacity: .7; }
p, ul, ol, pre, blockquote, table, h1, h2, h3, h4, h5, h6 { margin: 0 0 1mm; }
h1, h2, h3, h4, h5, h6 { font-size: 1.05em; }
.card-text > :last-child, .card-text > :last-child > :last-child, .column-title p { margin-bottom: 0; }
.column-title p { display: inline; }
ul, ol { padding-left: 4.5mm; }
li.task-list-item { list-style: none; margin-left: -4.5mm; }
li.task-list-item > ul, li.task-list-item > ol { padding-left: 9mm; }
input[type="checkbox"] { appearance: none; width: 3mm; height: 3mm; margin: 0 1.4mm 0 0; border: .3mm solid ${ink}; border-radius: .5mm; vertical-align: -.4mm; position: relative; }
input[type="checkbox"][checked]::after { content: "\\2713"; position: absolute; inset: 0; font-size: 2.8mm; line-height: 2.4mm; text-align: center; }
a { color: ${accent}; text-decoration: none; }
a.tag { font-size: .9em; }
mark { background: ${o.blackAndWhite ? 'none; font-weight: 700' : '#fff1a8'}; color: inherit; }
img { max-width: 100%; max-height: 60mm; height: auto; display: block; ${o.blackAndWhite ? 'filter: grayscale(1);' : ''} }
svg { max-width: 100%; height: auto; }
pre, code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: .88em; white-space: pre-wrap; }
table { border-collapse: collapse; max-width: 100%; }
td, th { border: .2mm solid ${line}; padding: .5mm 1mm; }
blockquote { border-left: .6mm solid ${line}; padding-left: 2mm; }
@media print { body { background: none; } .page { margin: 0; box-shadow: none; break-after: page; } .page:last-child { break-after: auto; } }
`;
}

/**
 * Moves content from the end of `el` into a copy until `fits()` is true. Returns the copy, or null if nothing
 * could be moved. Only used for a card that is taller than a whole page. Text is split between words, or between
 * letters when a single word is taller than the page.
 */
function splitOverflow(el, fits, byLetter = false) {
	const rest = el.cloneNode(false);
	while (!fits() && el.lastChild) {
		const last = el.lastChild;
		if (el.childNodes.length > 1) {
			rest.prepend(last);
			if (!fits()) continue;
			// It fits without the last piece, so put it back and try to split that piece instead.
			el.append(last);
		}
		if (last.nodeType === 3) {
			const words = byLetter ? Array.from(last.data) : last.data.split(/(?<=\s)/);
			let low = 0;
			let high = words.length;
			while (low < high) {
				const middle = Math.ceil((low + high) / 2);
				last.data = words.slice(0, middle).join('');
				if (fits()) low = middle;
				else high = middle - 1;
			}
			last.data = words.slice(0, low).join('');
			const moved = words.slice(low).join('');
			if (moved) rest.prepend(moved);
			if (!low) last.remove();
			break;
		}
		const canSplit = last.nodeType === 1 && last.childNodes.length > 0 && !/^(IMG|SVG|INPUT|TR|CANVAS)$/i.test(last.tagName);
		const inner = canSplit ? splitOverflow(last, fits, byLetter) : null;
		if (inner) {
			rest.prepend(inner);
			if (!last.childNodes.length) last.remove();
		} else {
			rest.prepend(last);
		}
		break;
	}
	return rest.childNodes.length ? rest : null;
}

/** Builds the pages inside `doc` and returns how many there are. */
function layoutBoard(doc, columns, boardTitle, o) {
	const [short, long] = PAPER[o.paper] || PAPER.A4;
	const width = o.landscape ? long : short;
	const height = o.landscape ? short : long;
	const bodyStyle = window.getComputedStyle(document.body);
	const font = bodyStyle.getPropertyValue('--font-text').trim() || bodyStyle.fontFamily || 'sans-serif';

	const sheet = new doc.defaultView.CSSStyleSheet();
	sheet.replaceSync(pageCss(o, width, height, font));
	doc.adoptedStyleSheets = [sheet];
	doc.title = boardTitle;
	doc.body.replaceChildren();

	const make = (parent, className, tag = 'div') => {
		const el = doc.createElement(tag);
		el.className = className;
		parent.append(el);
		return el;
	};

	const usable = width - 2 * MARGIN_MM;
	const automatic = Math.max(1, Math.floor((usable + 3) / (MIN_COLUMN_MM + 3)));
	const perPage = Math.min(o.columnsPerPage || automatic, Math.max(columns.length, 1));
	const columnWidth = (usable - 3 * (perPage - 1)) / perPage;

	const newPage = () => {
		const page = make(doc.body, 'page');
		if (o.showTitle) make(page, 'board-title').textContent = boardTitle;
		return make(page, 'columns');
	};

	for (let start = 0; start < columns.length; start += perPage) {
		// Each group of columns gets its own run of pages. `rows` holds the pages of this group.
		const rows = [newPage()];
		columns.slice(start, start + perPage).forEach((column, position) => {
			let row = -1;
			let box = null;
			const nextBox = () => {
				row += 1;
				if (!rows[row]) rows.push(newPage());
				// Keep later columns in their own place when an earlier one has already ended.
				while (rows[row].children.length < position) {
					const gap = make(rows[row], 'gap');
					gap.style.width = `${columnWidth}mm`;
				}
				box = make(rows[row], 'column');
				box.style.width = `${columnWidth}mm`;
				const title = make(box, 'column-title');
				title.append(...Array.from(doc.importNode(column.title, true).childNodes));
				make(title, 'count', 'span').textContent = row ? '(continued)' : String(column.count);
			};
			const fits = () => box.scrollHeight <= box.clientHeight + 1 && box.getBoundingClientRect().bottom <= rows[row].getBoundingClientRect().bottom + 0.5;
			nextBox();
			for (const source of column.cards) {
				const addCard = (content) => {
					const card = make(box, source.done ? 'card done' : 'card');
					if (o.tickBoxes) make(card, 'tick').textContent = source.done ? '\u2713' : '';
					const text = make(card, 'card-text');
					text.append(...content);
					return { card, text };
				};
				let { card, text } = addCard(Array.from(doc.importNode(source.el, true).childNodes));
				if (fits()) continue;
				if (box.querySelectorAll('.card').length > 1) {
					nextBox();
					box.append(card);
				}
				// Guard: every turn must place something, or we stop.
				for (let turn = 0; !fits() && turn < 200; turn++) {
					let rest = splitOverflow(text, fits);
					if (rest && !text.childNodes.length) {
						text.append(...Array.from(rest.childNodes));
						rest = splitOverflow(text, fits, true);
					}
					if (!rest) break;
					if (!text.childNodes.length) {
						text.append(...Array.from(rest.childNodes));
						break;
					}
					nextBox();
					({ card, text } = addCard(Array.from(rest.childNodes)));
				}
			}
		});
	}

	const pages = doc.querySelectorAll('.page');
	if (pages.length > 1) {
		pages.forEach((page, i) => (make(page, 'footer').textContent = `${i + 1} / ${pages.length}`));
	}
	return pages.length;
}

/* ---------- 4. Print the pages, or save them as a PDF ---------- */

/** Pictures inside the vault can only be read by Obsidian itself, so put their data into the page. */
async function embedImages(root) {
	await Promise.all(
		Array.from(root.querySelectorAll('img')).map(async (img) => {
			if (!img.src || /^(data|https?):/.test(img.src)) return;
			try {
				const blob = await (await fetch(img.src)).blob();
				img.src = await new Promise((done, failed) => {
					const reader = new FileReader();
					reader.onload = () => done(reader.result);
					reader.onerror = () => failed(reader.error);
					reader.readAsDataURL(blob);
				});
			} catch (e) {
				console.warn('Kanban Print: a picture could not be read', e);
			}
		}),
	);
}

/** Opens a hidden window that holds only the finished pages. Scripts on the page are blocked. */
async function openPrintWindow(doc) {
	const { remote } = require('electron');
	const body = doc.body.cloneNode(true);
	await embedImages(body);
	const css = Array.from(doc.adoptedStyleSheets)
		.map((sheet) => Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n'))
		.join('\n');
	const shell =
		'<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" ' +
		'content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data: https: http:"></head><body></body></html>';
	const win = new remote.BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
	try {
		await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(shell));
		await win.webContents.executeJavaScript(`(async () => {
			document.title = ${JSON.stringify(doc.title)};
			const style = document.createElement('style');
			style.textContent = ${JSON.stringify(css)};
			document.head.append(style);
			const pages = new DOMParser().parseFromString(${JSON.stringify(body.outerHTML)}, 'text/html');
			document.body.append(...pages.body.childNodes);
			const ready = Array.from(document.images, (img) => img.decode().catch(() => {}));
			await Promise.race([Promise.all(ready), new Promise((done) => setTimeout(done, 10000))]);
			await document.fonts.ready;
			return true;
		})()`);
		return win;
	} catch (e) {
		win.destroy();
		throw e;
	}
}

async function savePdf(doc, name) {
	const { remote } = require('electron');
	const choice = await remote.dialog.showSaveDialog({
		defaultPath: `${name}.pdf`,
		filters: [{ name: 'PDF', extensions: ['pdf'] }],
	});
	if (choice.canceled || !choice.filePath) return false;
	const win = await openPrintWindow(doc);
	try {
		const data = await win.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
		await require('fs').promises.writeFile(choice.filePath, Buffer.from(data));
	} finally {
		win.destroy();
	}
	return true;
}

async function printPages(doc, o) {
	const { remote } = require('electron');
	const printers = await remote.getCurrentWebContents().getPrintersAsync();
	if (!printers.length) {
		new Notice('No printer is set up on this computer. Use "Save as PDF" instead.');
		return;
	}
	const win = await openPrintWindow(doc);
	try {
		await new Promise((done, failed) => {
			win.webContents.print(
				{ silent: false, printBackground: true, landscape: o.landscape, pageSize: o.paper, margins: { marginType: 'none' } },
				(success, reason) => (success || /cancel/i.test(reason || '') ? done() : failed(new Error(reason))),
			);
		});
	} finally {
		win.destroy();
	}
}

/* ---------- 5. The preview window ---------- */

class PrintModal extends Modal {
	constructor(plugin, file, source) {
		super(plugin.app);
		this.plugin = plugin;
		this.file = file;
		this.board = parseBoard(source);
		this.options = Object.assign({}, plugin.options);
		this.tickBoxesFromBoard = !!this.board.settings['show-checkboxes'];
		if (this.tickBoxesFromBoard) this.options.tickBoxes = true;
		this.hidden = new Set();
		this.component = new Component();
	}

	async onOpen() {
		this.modalEl.addClass('kanban-print-modal');
		this.setTitle(`Print "${this.file.basename}"`);
		const body = this.contentEl.createDiv({ cls: 'kanban-print-body' });
		this.buildOptions(body.createDiv({ cls: 'kanban-print-options' }));
		this.previewEl = body.createDiv({ cls: 'kanban-print-preview' });
		this.frame = this.previewEl.createEl('iframe', { attr: { title: 'Print preview' } });
		const footer = this.contentEl.createDiv({ cls: 'kanban-print-footer' });
		this.statusEl = footer.createDiv({ cls: 'kanban-print-status', text: 'Preparing the board…' });
		const cancel = footer.createEl('button', { text: 'Cancel' });
		cancel.addEventListener('click', () => this.close());
		const { basename } = this.file;
		const doc = () => this.frame.contentDocument;
		this.buttons = [
			this.addAction(footer, 'Print', '', () => printPages(doc(), this.options)),
			this.addAction(footer, 'Save as PDF', 'mod-cta', async () => {
				if (await savePdf(doc(), basename)) new Notice('PDF saved.');
			}),
		];

		this.component.load();
		this.sourceEl = document.body.createDiv({ cls: 'kanban-print-source' });
		try {
			this.columns = await renderBoard(this.app, this.board, this.file.path, this.component, this.sourceEl);
		} catch (e) {
			console.error('Kanban Print', e);
			this.statusEl.setText('This board could not be prepared.');
			return;
		}
		if (!this.frame.isConnected) return; // closed while preparing
		this.resizer = new ResizeObserver(() => this.zoom());
		this.resizer.observe(this.previewEl);
		this.refresh();
	}

	buildOptions(el) {
		const o = this.options;
		const changed = () => {
			// A tick box setting that came from this board is not remembered for other boards.
			const tickBoxes = this.tickBoxesFromBoard ? this.plugin.options.tickBoxes : o.tickBoxes;
			this.plugin.saveOptions(Object.assign({}, o, { tickBoxes }));
			this.refresh();
		};
		new Setting(el).setName('Paper').addDropdown((d) =>
			d
				.addOptions({ A4: 'A4', Letter: 'Letter', A3: 'A3' })
				.setValue(o.paper)
				.onChange((v) => {
					o.paper = v;
					changed();
				}),
		);
		new Setting(el).setName('Direction').addDropdown((d) =>
			d
				.addOptions({ landscape: 'Landscape', portrait: 'Portrait' })
				.setValue(o.landscape ? 'landscape' : 'portrait')
				.onChange((v) => {
					o.landscape = v === 'landscape';
					changed();
				}),
		);
		new Setting(el).setName('Columns per page').addDropdown((d) => {
			d.addOption('0', 'Automatic');
			for (let i = 1; i <= 8; i++) d.addOption(String(i), String(i));
			d.setValue(String(o.columnsPerPage)).onChange((v) => {
				o.columnsPerPage = Number(v);
				changed();
			});
		});
		new Setting(el).setName('Text size').addDropdown((d) =>
			d
				.addOptions({ 8: 'Small', 10: 'Normal', 12: 'Large', 15: 'Extra large' })
				.setValue(String(o.textSize))
				.onChange((v) => {
					o.textSize = Number(v);
					changed();
				}),
		);
		const toggle = (name, key) =>
			new Setting(el).setName(name).addToggle((t) =>
				t.setValue(o[key]).onChange((v) => {
					o[key] = v;
					if (key === 'tickBoxes') this.tickBoxesFromBoard = false;
					changed();
				}),
			);
		toggle('Black and white', 'blackAndWhite');
		toggle('Tick box on every card', 'tickBoxes');
		toggle('Board name on every page', 'showTitle');
		if (this.board.columns.length) new Setting(el).setName('Columns to print').setHeading();
		this.board.columns.forEach((column, i) => {
			new Setting(el).setName(column.title || 'Untitled').addToggle((t) =>
				t.setValue(true).onChange((v) => {
					if (v) this.hidden.delete(i);
					else this.hidden.add(i);
					this.refresh();
				}),
			);
		});
	}

	refresh() {
		if (!this.columns) return;
		const chosen = this.columns.filter((c, i) => !this.hidden.has(i));
		const doc = this.frame.contentDocument;
		const pages = chosen.length ? layoutBoard(doc, chosen, this.file.basename, this.options) : 0;
		if (!chosen.length) doc.body.replaceChildren();
		this.pages = pages;
		this.setBusy(!!this.busy);
		this.statusEl.setText(pages ? `${pages} ${pages === 1 ? 'page' : 'pages'}` : 'Nothing to print');
		this.zoom();
	}

	/** Shrinks the whole frame to fit. The pages inside keep their real size, so lines break as they will on paper. */
	zoom() {
		const doc = this.frame.contentDocument;
		const page = doc && doc.querySelector('.page');
		if (!page || !this.previewEl.clientWidth) return;
		const scale = Math.min(1, this.previewEl.clientWidth / (page.offsetWidth + 40));
		this.frame.style.width = `${100 / scale}%`;
		this.frame.style.height = `${100 / scale}%`;
		this.frame.style.transform = `scale(${scale})`;
	}

	addAction(parent, text, cls, action) {
		const button = parent.createEl('button', { text, cls });
		button.disabled = true;
		button.addEventListener('click', async () => {
			this.setBusy(true);
			try {
				await action();
			} catch (e) {
				console.error('Kanban Print', e);
				new Notice(`${text} did not work: ${e.message}`);
			}
			this.setBusy(false);
		});
		return button;
	}

	setBusy(busy) {
		this.busy = busy;
		this.buttons.forEach((button) => (button.disabled = busy || !this.pages));
	}

	onClose() {
		if (this.resizer) this.resizer.disconnect();
		if (this.sourceEl) this.sourceEl.remove();
		this.component.unload();
		this.contentEl.empty();
	}
}

/* ---------- The plugin ---------- */

module.exports = class KanbanPrintPlugin extends Plugin {
	async onload() {
		this.options = Object.assign({}, DEFAULTS, await this.loadData());
		this.addCommand({
			id: 'print-board',
			name: 'Print board',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!this.isBoard(file)) return false;
				if (!checking) this.openPrint(file);
				return true;
			},
		});
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file) => {
				if (!this.isBoard(file)) return;
				menu.addItem((item) =>
					item
						.setTitle('Print board')
						.setIcon('printer')
						.onClick(() => this.openPrint(file)),
				);
			}),
		);
	}

	isBoard(file) {
		if (!file || file.extension !== 'md') return false;
		const cache = this.app.metadataCache.getFileCache(file);
		return !!(cache && cache.frontmatter && cache.frontmatter['kanban-plugin']);
	}

	async openPrint(file) {
		// Save first, so a card typed a moment ago is printed too.
		const view = this.app.workspace.getActiveViewOfType(TextFileView);
		if (view && view.file === file) await view.save();
		const source = await this.app.vault.read(file);
		if (!parseBoard(source).columns.length) {
			new Notice('This board has no columns to print.');
			return;
		}
		new PrintModal(this, file, source).open();
	}

	async saveOptions(options) {
		this.options = Object.assign({}, options);
		await this.saveData(this.options);
	}
};

module.exports.testing = { parseBoard, tidyCard };
