// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

import { h, icon, iconButton, call, api, ftp, ask, confirm, attempt, showMenu, toast, fail } from './ui.js';

const DISKS = ['d64', 'd71', 'd81', 'g64', 'g71'];
const TEXTS = ['txt', 'nfo', 'diz', 'me', 'doc', 'readme', '1st'];
const RUNNERS = { prg: ['run_prg', 'Run'], sid: ['sidplay', 'Play'], mod: ['modplay', 'Play'], crt: ['run_crt', 'Run'] };

const ext = (n) => n.toLowerCase().split('.').pop();
const isText = (n) => TEXTS.includes(ext(n)) || n.toLowerCase().startsWith('readme');
const join = (dir, n) => (dir.endsWith('/') ? dir + n : `${dir}/${n}`);
const size = (b) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : b < 1073741824 ? `${(b / 1048576).toFixed(1)} MB` : `${(b / 1073741824).toFixed(1)} GB`);
const cleanName = (n) => { const t = n.trim(); if (!t || /[/\\\r\n]/.test(t) || t === '.' || t === '..') throw new Error('That name cannot be used.'); return t; };

/** The file tree of the device. */
export class FileManager {
  constructor(root, { onDrives, onRun }) {
    this.onDrives = onDrives; this.onRun = onRun;
    this.tree = h('div.tree', { tabIndex: 0, role: 'tree', ariaLabel: 'Files on the device' });
    this.foot = h('div.pane-foot'); this.bar = h('progress', { max: 1, value: 0, hidden: true });
    root.replaceChildren(
      h('div.pane-head', {}, h('b', 'File System'),
        iconButton('upload', 'Upload', (e) => this.uploadMenu(e.currentTarget)), iconButton('newfolder', 'New Folder', attempt(() => this.newFolder())), iconButton('refresh', 'Refresh', () => this.refresh())),
      this.tree, this.bar, this.foot);
    this.tree.addEventListener('click', (e) => this.click(e));
    this.tree.addEventListener('dblclick', (e) => { const n = this.at(e); if (n && !e.target.closest('.twist')) this.activate(n); });
    this.tree.addEventListener('contextmenu', (e) => { e.preventDefault(); const n = this.at(e); if (n && !this.sel.has(n)) this.select(n); else if (!n) this.select(null); this.contextMenu(e.clientX, e.clientY); });
    this.tree.addEventListener('keydown', (e) => this.keydown(e));
    this.tree.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; this.mark(this.dirOf(this.at(e))); });
    this.tree.addEventListener('dragleave', () => this.mark(undefined));
    this.tree.addEventListener('drop', (e) => {
      e.preventDefault(); this.mark(undefined);
      const paths = [...e.dataTransfer.files].map((f) => window.host.pathOf(f)).filter(Boolean);
      if (paths.length) this.upload(paths, this.dirOf(this.at(e)));
    });
    this.reset();
  }

  reset() { this.root = { name: 'Device', path: '/', isDirectory: true, open: true, parent: null }; this.sel = new Set(); this.anchor = null; this.rows = []; this.tree.replaceChildren(); this.say(''); }
  say(t) { this.foot.textContent = t; this.foot.title = t; }

  async load(node) {
    if (node.loading) return;
    node.loading = true; this.draw();
    try {
      const old = new Map((node.children ?? []).map((c) => [c.name, c]));
      const list = await ftp('list', node.path);
      node.children = list.map((e) => { const o = old.get(e.name); return o && o.isDirectory === e.isDirectory ? Object.assign(o, e) : { ...e, parent: node, open: false }; });
      const alive = new Set(node.children); this.sel = new Set([...this.sel].filter((s) => s.parent !== node || alive.has(s)));
      this.say(`${list.length} item${list.length === 1 ? '' : 's'}${node.parent ? ` in ${node.name}` : ''}`);
    } catch (e) {
      node.children = undefined; if (node.parent) node.open = false;
      this.say(node.parent ? `${node.name} is unavailable: ${e.message}` : e.message);
    } finally { node.loading = false; this.draw(); }
  }

  refresh() { return this.load(this.dirOf([...this.sel][0])); }
  dirOf(n) { return !n ? this.root : n.isDirectory ? n : n.parent; }

  draw() {
    const rows = [];
    const walk = (node, depth) => {
      for (const c of node.children ?? []) {
        const row = h(`div.node${this.sel.has(c) ? '.sel' : ''}${c.open ? '.open' : ''}`, { role: 'treeitem', title: c.name, ariaSelected: String(this.sel.has(c)) },
          h('span.twist', {}, c.isDirectory && icon('chevron')), h(c.isDirectory ? 'span.dir' : 'span.doc', {}, icon(c.isDirectory ? 'folder' : 'file')),
          h('span.name', c.name), h('span.size', c.loading ? 'Loading…' : c.isDirectory ? '' : size(c.size)));
        row.style.paddingLeft = `${4 + depth * 15}px`; row.node = c; rows.push(row);
        if (c.open) walk(c, depth + 1);
      }
    };
    walk(this.root, 0);
    this.rows = rows;
    const top = this.tree.scrollTop;
    this.tree.replaceChildren(...rows);
    this.tree.scrollTop = top;
  }

  at(e) { return e.target.closest?.('.node')?.node; }
  mark(dir) { this.tree.classList.toggle('drop', dir === this.root); for (const r of this.rows) r.classList.toggle('drop', r.node === dir); }

  /** Updates classes in place: rebuilding the rows would break double clicks. */
  select(node, { toggle, range } = {}) {
    if (range && this.anchor) {
      const nodes = this.rows.map((r) => r.node); const [a, b] = [nodes.indexOf(this.anchor), nodes.indexOf(node)].sort((x, y) => x - y);
      this.sel = new Set(nodes.slice(Math.max(a, 0), b + 1));
    } else {
      if (toggle) { if (!this.sel.delete(node)) this.sel.add(node); } else this.sel = new Set(node ? [node] : []);
      this.anchor = node;
    }
    for (const r of this.rows) { r.classList.toggle('sel', this.sel.has(r.node)); r.ariaSelected = String(this.sel.has(r.node)); }
  }

  click(e) {
    const n = this.at(e);
    if (!n) { this.select(null); return; }
    this.select(n, { toggle: e.ctrlKey, range: e.shiftKey });
    if (e.target.closest('.twist') && n.isDirectory) this.toggle(n);
  }

  toggle(n, open = !n.open) { n.open = open; if (open && !n.children) this.load(n); else this.draw(); }

  keydown(e) {
    const nodes = this.rows.map((r) => r.node); const cur = this.anchor ?? nodes[0]; const i = nodes.indexOf(cur);
    const go = (k) => { const n = nodes[Math.max(0, Math.min(nodes.length - 1, k))]; if (n) { this.select(n); this.rows[nodes.indexOf(n)].scrollIntoView({ block: 'nearest' }); } };
    if (!cur) return;
    if (e.key === 'ArrowDown') go(this.sel.size ? i + 1 : 0);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(nodes.length - 1);
    else if (e.key === 'ArrowRight' && cur.isDirectory) { if (!cur.open) this.toggle(cur, true); else go(i + 1); }
    else if (e.key === 'ArrowLeft') { if (cur.open) this.toggle(cur, false); else if (cur.parent?.parent) go(nodes.indexOf(cur.parent)); }
    else if (e.key === 'Enter') this.activate(cur);
    else if (e.key === 'Delete') attempt(() => this.remove())();
    else if (e.key === 'F2') attempt(() => this.rename())();
    else if (e.key === 'F5') this.refresh();
    else return;
    e.preventDefault(); e.stopPropagation();
  }

  activate(n) {
    if (n.isDirectory) this.toggle(n);
    else if (isText(n.name)) this.view(n);
    else if (DISKS.includes(ext(n.name))) this.runDisk(n);
    else if (RUNNERS[ext(n.name)]) this.run(n, RUNNERS[ext(n.name)][0]);
  }

  contextMenu(x, y) {
    const all = [...this.sel]; const n = all.length === 1 ? all[0] : null; const items = [];
    if (n && !n.isDirectory) {
      const e = ext(n.name);
      if (isText(n.name)) items.push({ label: 'View', run: () => this.view(n) }, null);
      else if (DISKS.includes(e)) items.push({ label: 'Run Disk', run: () => this.runDisk(n) }, { label: 'Mount on Drive A', run: () => this.mount(n, 'a') }, { label: 'Mount on Drive B', run: () => this.mount(n, 'b') }, null);
      else if (RUNNERS[e]) { items.push({ label: RUNNERS[e][1], run: () => this.run(n, RUNNERS[e][0]) }); if (e === 'prg') items.push({ label: 'Load', run: () => this.run(n, 'load_prg') }); items.push(null); }
      items.push({ label: 'Download…', run: attempt(() => this.download(n)) });
    }
    items.push({ label: 'Upload Files…', run: () => this.pick(false) }, { label: 'Upload Folder…', run: () => this.pick(true) }, { label: 'New Folder…', run: attempt(() => this.newFolder()) });
    for (const t of ['d64', 'd71', 'd81', 'dnp']) items.push({ label: `New ${t.toUpperCase()} Image…`, run: attempt(() => this.newImage(t)) });
    if (all.length) {
      items.push(null);
      if (n) items.push({ label: 'Copy Path', run: () => { call('copy', n.path); this.say(`Copied: ${n.path}`); } });
      items.push({ label: 'Move To…', run: attempt(() => this.move()) });
      if (n) items.push({ label: 'Rename…', run: attempt(() => this.rename()) });
      items.push({ label: 'Delete…', run: attempt(() => this.remove()) });
    }
    showMenu(items, x, y);
  }

  async act(text, done, fn) { this.say(text); try { await fn(); this.say(done); this.onRun(); } catch (e) { this.say(''); fail(e); } }
  run(n, runner) { return this.act(`Starting ${n.name}…`, `Started ${n.name}`, () => api('runPath', runner, n.path)); }
  mount(n, drive) { return this.act(`Mounting ${n.name}…`, `Mounted ${n.name} on Drive ${drive.toUpperCase()}`, async () => { await api('mount', drive, n.path); this.onDrives(); }); }
  runDisk(n) {
    return this.act(`Mounting and running ${n.name}…`, `Loading ${n.name}`, async () => {
      await api('mount', 'a', n.path); this.onDrives();
      await api('typeCommand', 'load');
      await new Promise((r) => { setTimeout(r, 3000); });
      await api('typeCommand', 'run');
    });
  }

  async view(n) {
    this.say(`Downloading ${n.name}…`);
    try { const text = await call('readText', n.path); this.say(`Viewing ${n.name}`); await ask({ title: n.name, body: h('pre', { tabIndex: 0 }, text), ok: 'Close', cancel: null, wide: true }); } catch (e) { this.say(''); fail(e); }
  }

  async download(n) {
    this.say(`Downloading ${n.name}…`);
    const path = await call('download', n.path, n.name).catch((e) => { this.say(''); throw e; });
    this.say(path ? `Saved to ${path}` : '');
  }

  uploadMenu(el) { const r = el.getBoundingClientRect(); showMenu([{ label: 'Upload Files…', run: () => this.pick(false) }, { label: 'Upload Folder…', run: () => this.pick(true) }], r.left, r.bottom + 3); }
  async pick(folders) { const dir = this.dirOf([...this.sel][0]); const paths = await call('pickUpload', folders); if (paths.length) await this.upload(paths, dir); }

  async upload(paths, dir) {
    if (this.uploading) { toast('Wait for the current upload to finish.', { bad: true }); return; }
    this.uploading = true; this.bar.hidden = false; this.bar.value = 0;
    try { await call('upload', dir.path, paths); dir.open = true; await this.load(dir); this.say('Upload complete'); } catch (e) { this.say('Upload failed'); fail(e); await this.load(dir); } finally { this.uploading = false; this.bar.hidden = true; }
  }
  progress({ name, done, total }) { this.bar.value = total ? done / total : 1; if (name) this.say(`Uploading ${name} (${done + 1}/${total})`); }

  async newFolder() {
    const dir = this.dirOf([...this.sel][0]);
    const r = await ask({ title: 'New Folder', text: `In ${dir.path}`, ok: 'Create', fields: [{ name: 'name', label: 'Folder name' }] });
    if (!r) return;
    await ftp('mkdir', join(dir.path, cleanName(r.name))); dir.open = true; await this.load(dir);
  }

  async newImage(type) {
    const dir = this.dirOf([...this.sel][0]);
    const fields = [{ name: 'name', label: 'File name', value: `Untitled.${type}` }];
    if (type === 'd64') fields.push({ name: 'tracks', label: 'Tracks', options: ['35', '40'], value: '35' });
    if (type === 'dnp') fields.push({ name: 'tracks', label: 'Tracks (1–255)', type: 'number', min: 1, max: 255, value: '255' });
    const r = await ask({ title: `New ${type.toUpperCase()} Disk Image`, text: `In ${dir.path}`, ok: 'Create', fields });
    if (!r) return;
    let name = cleanName(r.name); if (ext(name) !== type) name += `.${type}`;
    const tracks = Number(r.tracks ?? 0);
    if (type === 'dnp' && !(tracks >= 1 && tracks <= 255)) throw new Error('DNP needs between 1 and 255 tracks.');
    await api('createImage', type, join(dir.path, name), tracks); dir.open = true; await this.load(dir); this.say(`Created ${name}`);
  }

  async rename() {
    const [n] = this.sel; if (!n || this.sel.size !== 1) return;
    const r = await ask({ title: 'Rename', ok: 'Rename', fields: [{ name: 'name', label: 'New name', value: n.name }] });
    if (!r || r.name.trim() === n.name) return;
    await ftp('rename', n.path, join(n.parent.path, cleanName(r.name))); this.forget(n); await this.load(n.parent);
  }

  async move() {
    const nodes = [...this.sel]; if (!nodes.length) return;
    const clip = await call('clipboardText');
    const r = await ask({ title: `Move ${nodes.length === 1 ? nodes[0].name : `${nodes.length} items`}`, ok: 'Move', fields: [{ name: 'dir', label: 'Destination folder', value: clip.startsWith('/') && !clip.includes('\n') ? clip : nodes[0].parent.path }] });
    const dir = r?.dir.trim(); if (!dir) return;
    if (!dir.startsWith('/')) throw new Error('The destination must start with /');
    await this.each(nodes, (n) => ftp('rename', n.path, join(dir, n.name)), 'Move');
    const target = this.find(dir); if (target?.children) await this.load(target);
  }

  async remove() {
    const nodes = [...this.sel]; if (!nodes.length) return;
    if (!await confirm(`Delete ${nodes.length === 1 ? nodes[0].name : `${nodes.length} items`}?`, 'This cannot be undone. Folders must be empty.', 'Delete')) return;
    await this.each(nodes, (n) => ftp('remove', n.path, n.isDirectory), 'Delete');
  }

  async each(nodes, fn, what) {
    const errors = [];
    for (const n of nodes) { try { await fn(n); this.forget(n); } catch (e) { errors.push(`${n.name}: ${e.message}`); } }
    for (const p of new Set(nodes.map((n) => n.parent))) await this.load(p);
    if (errors.length) await ask({ title: `${what} failed`, text: errors.join('\n'), cancel: null });
  }
  forget(n) { this.sel.delete(n); if (this.anchor === n) this.anchor = null; }
  find(path) { let n = this.root; for (const p of path.split('/').filter(Boolean)) { n = n.children?.find((c) => c.name === p); if (!n) return null; } return n; }
}
