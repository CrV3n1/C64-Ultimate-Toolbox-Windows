// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

import { h, api, call, menuUnder, save, settings, confirm, attempt } from './ui.js';
import { disassemble, hex } from './disasm.js';
import { tokenize, highlight, SPECIAL } from './basic.js';
import { SAMPLES } from './samples.js';

const PLACES = [['Zero Page', 0x0000], ['Screen', 0x0400], ['BASIC', 0x0801], ['VIC-II', 0xd000], ['SID', 0xd400], ['Color RAM', 0xd800], ['CIA 1', 0xdc00]];
const PAGE = 256;

function screenChar(b) {
  if (b >= 1 && b <= 0x1a) return String.fromCharCode(b + 64);
  if (b >= 0x20 && b <= 0x7e) return String.fromCharCode(b);
  if (b >= 0xc1 && b <= 0xda) return String.fromCharCode(b - 0x80);
  return '·';
}

export class MemoryBrowser {
  constructor() {
    this.address = 0; this.data = new Uint8Array(); this.original = new Uint8Array(); this.sel = null; this.high = true; this.editing = false;
    this.field = h('input', { type: 'text', value: '0000', size: 5, maxLength: 5, ariaLabel: 'Address in hexadecimal', onkeydown: (e) => { if (e.key === 'Enter') this.go(); } });
    this.jump = h('select', { ariaLabel: 'Jump to', onchange: () => { const i = this.jump.selectedIndex; this.jump.selectedIndex = 0; if (i) this.load(PLACES[i - 1][1]); } },
      h('option', 'Jump to…'), PLACES.map(([n, a]) => h('option', `${n} ($${hex(a, 4)})`)));
    this.view = h('div.hex', { tabIndex: 0, onmousedown: (e) => this.pick(e), onkeydown: (e) => this.type(e) });
    this.status = h('span.dim');
    this.auto = h('input', { type: 'checkbox', onchange: () => { clearInterval(this.timer); if (this.auto.checked) this.timer = setInterval(() => { if (!this.editing && !this.busy && this.el.isConnected) this.load(this.address, true); }, 250); } });
    this.edit = h('input', { type: 'checkbox', onchange: () => { this.editing = this.edit.checked; this.sel = null; this.revert(); this.view.classList.toggle('editing', this.editing); } });
    this.write = h('button.primary', { hidden: true, onclick: () => this.commit() }, 'Write');
    this.undo = h('button', { hidden: true, onclick: () => this.revert() }, 'Revert');
    this.el = h('div', {}, h('div.bar', {}, h('button', { onclick: () => this.load(Math.max(0, this.address - PAGE)), title: 'Previous page' }, '◀'), h('span', '$'), this.field, h('button', { onclick: () => this.go() }, 'Go'), this.jump, h('button', { onclick: () => this.load(Math.min(0xff00, this.address + PAGE)), title: 'Next page' }, '▶')),
      this.view, h('div.bar.foot', {}, h('label.check', {}, this.auto, 'Auto-refresh'), h('label.check', {}, this.edit, 'Edit'), this.write, this.undo, h('span.grow'), this.status));
  }

  stop() { clearInterval(this.timer); this.auto.checked = false; }
  go() { const v = parseInt(this.field.value.trim().replace(/^\$/, ''), 16); if (v >= 0 && v <= 0xffff) this.load(v); else this.status.textContent = 'Enter an address from 0000 to FFFF'; }

  async load(address, quiet) {
    if (this.busy) { this.next = address; return; }
    this.busy = true;
    if (!quiet) this.status.textContent = 'Loading…';
    try {
      const data = await api('readMem', address, Math.min(PAGE, 0x10000 - address));
      this.address = address; this.data = Uint8Array.from(data); this.original = Uint8Array.from(data); this.sel = null;
      if (document.activeElement !== this.field) this.field.value = hex(address, 4);
      this.status.textContent = `${data.length} bytes at $${hex(address, 4)}`; this.draw();
    } catch (e) { this.status.textContent = e.message; if (quiet) this.stop(); } finally { this.busy = false; }
    if (this.next !== undefined) { const n = this.next; this.next = undefined; await this.load(n); }
  }

  draw() {
    const rows = [];
    for (let r = 0; r < this.data.length; r += 16) {
      const row = h('div', {}, h('span.addr', `${hex(this.address + r, 4)}:`)); let chars = '';
      for (let i = r; i < Math.min(r + 16, this.data.length); i++) {
        const cell = h('i', hex(this.data[i])); cell.dataset.i = i;
        if (i % 16 === 8) cell.classList.add('mid');
        if (this.data[i] !== this.original[i]) cell.classList.add('changed');
        if (this.editing && i === this.sel) cell.classList.add('sel');
        row.append(cell); chars += screenChar(this.data[i]);
      }
      row.append(h('span.chars', chars)); rows.push(row);
    }
    this.view.replaceChildren(...rows);
    const changed = this.data.some((b, i) => b !== this.original[i]);
    this.write.hidden = !changed; this.undo.hidden = !changed;
  }

  pick(e) { const c = e.target.closest('i'); if (this.editing && c) { this.sel = Number(c.dataset.i); this.high = true; this.draw(); } }
  type(e) {
    if (!this.editing || this.sel === null || e.ctrlKey) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 }[e.key];
    if (step) { const n = this.sel + step; if (n >= 0 && n < this.data.length) { this.sel = n; this.high = true; } } else if (/^[0-9a-f]$/i.test(e.key)) {
      const v = parseInt(e.key, 16); const b = this.data[this.sel];
      this.data[this.sel] = this.high ? (v << 4) | (b & 15) : (b & 0xf0) | v;
      if (!this.high && this.sel + 1 < this.data.length) this.sel++;
      this.high = !this.high;
    } else return;
    e.preventDefault(); e.stopPropagation(); this.draw();
  }
  revert() { this.data = Uint8Array.from(this.original); this.draw(); }
  async commit() {
    let n = 0; const target = Uint8Array.from(this.data); this.write.disabled = true;
    try { for (let i = 0; i < target.length; i++) if (target[i] !== this.original[i]) { await api('writeByte', this.address + i, target[i]); this.original[i] = target[i]; n++; } this.status.textContent = `Wrote ${n} byte${n === 1 ? '' : 's'}`; } catch (e) { this.status.textContent = e.message; } finally { this.write.disabled = false; this.draw(); }
  }
}

const HELP = `Available commands:
  m <addr>             Memory dump, 256 bytes
  m <start> <end>      Memory dump, range
  d <addr>             Disassemble from address
  d <start> <end>      Disassemble range
  h <start> <end> <b>  Hunt for byte pattern
  f <start> <end> <b>  Fill range with byte
  r <addr>             Read single byte
  w <addr> <byte>      Write single byte
  clear                Clear screen
  help                 This help text
All values in hexadecimal.`;

const address = (s) => { const t = (s ?? '').replace(/^\$/, ''); return /^[0-9a-f]{1,4}$/i.test(t) ? parseInt(t, 16) : null; };
const byteOf = (s) => (/^[0-9a-f]{1,2}$/i.test(s ?? '') ? parseInt(s, 16) : null);

/** Runs one monitor command and returns its output. */
export async function monitor(line, client) {
  const [cmd, ...args] = line.trim().split(/\s+/);
  const start = address(args[0]);
  const span = (size, limit = 0x10000) => {
    const end = args[1] === undefined ? start + size - 1 : address(args[1]);
    if (end === null || end < start) throw new Error('Invalid address range');
    return Math.min(Math.min(end, 0xffff) - start + 1, limit);
  };
  const usage = (u) => { throw new Error(`Usage: ${u}`); };
  switch (cmd.toLowerCase()) {
    case 'help': case '?': return HELP;
    case 'm': {
      if (start === null) usage('m <addr> [end_addr]');
      const d = await client('readMem', start, span(256, 0x1000)); const out = [];
      for (let r = 0; r < d.length; r += 16) { const row = [...d.subarray(r, r + 16)]; out.push(`${hex(start + r, 4)}: ${row.map((b) => hex(b)).join(' ').padEnd(47)}  ${row.map((b) => (b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.')).join('')}`); }
      return out.join('\n');
    }
    case 'd':
      if (start === null) usage('d <addr> [end_addr]');
      return disassemble(await client('readMem', start, span(64, 0x1000)), start);
    case 'h': {
      const pattern = args.slice(2).map(byteOf);
      if (start === null || !pattern.length || pattern.includes(null)) usage('h <start> <end> <byte1> [byte2] ...');
      const d = await client('readMem', start, span()); const found = [];
      for (let i = 0; i + pattern.length <= d.length; i++) if (pattern.every((b, j) => d[i + j] === b)) found.push(`$${hex(start + i, 4)}`);
      return found.length ? `Found at: ${found.slice(0, 512).join(' ')}${found.length > 512 ? ` … (${found.length} in all)` : ''}` : 'Pattern not found.';
    }
    case 'f': {
      const v = byteOf(args[2]);
      if (start === null || v === null) usage('f <start> <end> <byte>');
      const n = span(); await client('writeMem', start, new Uint8Array(n).fill(v));
      return `Filled $${hex(start, 4)}-$${hex(start + n - 1, 4)} with $${hex(v)}`;
    }
    case 'r': { if (start === null) usage('r <addr>'); const [b] = await client('readMem', start, 1); return `$${hex(start, 4)} = $${hex(b)} (${b})`; }
    case 'w': { const v = byteOf(args[1]); if (start === null || v === null) usage('w <addr> <byte>'); await client('writeByte', start, v); return `Wrote $${hex(v)} to $${hex(start, 4)}`; }
    default: throw new Error(`Unknown command: ${cmd}. Type 'help' for commands.`);
  }
}

export class Monitor {
  constructor() {
    this.history = []; this.pos = 0;
    this.out = h('div'); this.input = h('input', { type: 'text', spellcheck: false, ariaLabel: 'Monitor command', onkeydown: (e) => this.key(e) });
    this.term = h('div.term', { onclick: () => { if (getSelection().isCollapsed) this.input.focus(); } }, this.out, h('form', { onsubmit: (e) => { e.preventDefault(); this.run(); } }, h('span.dim', '>'), this.input));
    this.el = h('div', {}, this.term); this.print("Ultimate Toolbox Remote Monitor\nType 'help' for a list of commands.\n");
  }
  print(t) { this.out.append(h('div', `${t}\n`)); while (this.out.childNodes.length > 400) this.out.firstChild.remove(); this.term.scrollTop = this.term.scrollHeight; }
  key(e) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault(); this.pos = Math.max(0, Math.min(this.history.length, this.pos + (e.key === 'ArrowUp' ? -1 : 1))); this.input.value = this.history[this.pos] ?? '';
  }
  async run() {
    const line = this.input.value.trim(); if (!line || this.busy) return;
    this.input.value = ''; this.history.push(line); this.pos = this.history.length;
    if (/^(clear|cls)$/i.test(line)) { this.out.replaceChildren(); return; }
    this.print(`> ${line}`); this.busy = true;
    try { this.print(await monitor(line, api)); } catch (e) { this.print(e.message); } finally { this.busy = false; }
  }
}

export class BasicPad {
  constructor({ onRun }) {
    this.onRun = onRun;
    this.pre = h('pre', { ariaHidden: 'true' });
    this.area = h('textarea', { spellcheck: false, ariaLabel: 'BASIC program', oninput: () => this.changed(), onscroll: () => { this.pre.scrollTop = this.area.scrollTop; this.pre.scrollLeft = this.area.scrollLeft; }, onkeydown: (e) => this.key(e) });
    this.name = h('span.dim'); this.count = h('span.dim'); this.error = h('span.error');
    this.codes = h('div.codes', { hidden: true }, SPECIAL.filter(([c]) => c !== '{rght}' && c !== '{clear}').map(([c]) => h('button', { onclick: () => this.insert(c) }, c)));
    this.runButton = h('button.primary', { title: 'Upload and run (Ctrl+Enter)', onclick: () => this.run() }, 'Run on C64');
    this.el = h('div.basic', {}, h('div.bar', {}, h('button', { onclick: (e) => this.fileMenu(e.currentTarget) }, 'File ▾'), h('button', { onclick: (e) => this.sampleMenu(e.currentTarget) }, 'Samples ▾'), h('button', { onclick: () => { this.codes.hidden = !this.codes.hidden; } }, 'Special Codes'), this.name, h('span.grow'), this.runButton),
      h('div.editor', {}, this.pre, this.area), this.codes, h('div.bar.foot', {}, this.count, this.error));
    // The text is kept between sessions, so closing the window loses nothing.
    const draft = settings.basicDraft ?? SAMPLES[0].code; this.file = null; this.saved = SAMPLES.some((s) => s.code === draft) ? draft : ''; this.set(draft);
  }
  set(t) { this.area.value = t; this.area.scrollTop = 0; this.error.textContent = ''; this.changed(); }
  changed() {
    const t = this.area.value;
    this.pre.replaceChildren(...highlight(t).map((p) => (p.kind ? h(`span.t-${p.kind}`, p.text) : p.text)), '\n\n');
    const n = t.split('\n').filter((l) => l.trim()).length; this.count.textContent = `${n} line${n === 1 ? '' : 's'}`;
    this.name.textContent = `${this.file ?? 'Untitled'}${t !== this.saved ? ' •' : ''}`;
    clearTimeout(this.timer); this.timer = setTimeout(() => save('basicDraft', t), 500);
  }
  key(e) {
    if (!e.ctrlKey || e.altKey) return;
    if (e.key === 'Enter') this.run(); else if (e.key.toLowerCase() === 's') this.save(e.shiftKey); else if (e.key.toLowerCase() === 'o') this.open(); else return;
    e.preventDefault(); e.stopPropagation();
  }
  insert(c) { this.area.focus(); document.execCommand('insertText', false, c); } // keeps undo working
  async clean() { return this.area.value === this.saved || !this.area.value.trim() || confirm('Discard changes?', 'The program in the editor has changes that are not saved to a file.', 'Discard'); }
  fileMenu(el) { menuUnder(el, [{ label: 'New', run: async () => { if (await this.clean()) { await call('newBasic'); this.load(null, ''); } } }, { label: 'Open…   Ctrl+O', run: () => this.open() }, null, { label: 'Save   Ctrl+S', run: () => this.save(false) }, { label: 'Save As…   Ctrl+Shift+S', run: () => this.save(true) }]); }
  sampleMenu(el) { menuUnder(el, SAMPLES.map((s) => ({ label: s.name, run: async () => { if (await this.clean()) { await call('newBasic'); this.load(null, s.code); } } }))); }
  load(name, text) { this.file = name; this.saved = text; this.set(text); }
  async open() { await attempt(async () => { if (!await this.clean()) return; const f = await call('openBasic'); if (f) this.load(f.name, f.text); })(); }
  async save(as) { await attempt(async () => { const text = this.area.value; const n = await call('saveBasic', text, as); if (n) { this.file = n; this.saved = text; this.changed(); } })(); }
  async run() {
    if (this.runButton.disabled) return;
    this.runButton.disabled = true; this.error.textContent = '';
    try {
      const { data, end } = tokenize(this.area.value);
      await api('writeMem', 0x0801, data);
      await api('writeMem', 0x002d, Uint8Array.of(end & 255, end >> 8));
      await api('typeCommand', 'run'); this.onRun();
    } catch (e) { this.error.textContent = e.message; } finally { this.runButton.disabled = false; }
  }
}
