// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

import { h, icon, iconButton, api, ask, confirm, attempt, slider, choice, save, settings, toast, fail } from './ui.js';

// ---- CRT presets ----------------------------------------------------------

const BASE = {
  scanlineIntensity: 0, scanlineWidth: 0.5, blurRadius: 0, bloomIntensity: 0, bloomRadius: 0.5, afterglowStrength: 0, afterglowDecaySpeed: 5,
  tintMode: 0, tintStrength: 1, maskType: 0, maskIntensity: 0, curvatureAmount: 0, vignetteStrength: 0,
};
export const PRESETS = {
  Clean: {},
  'Home CRT': { scanlineIntensity: 0.4, blurRadius: 0.3, bloomIntensity: 0.25, maskType: 2, maskIntensity: 0.3, curvatureAmount: 0.3, vignetteStrength: 0.2 },
  'P3 Amber': { scanlineIntensity: 0.35, blurRadius: 0.2, bloomIntensity: 0.3, afterglowStrength: 0.5, tintMode: 1, maskType: 1, maskIntensity: 0.15, curvatureAmount: 0.25, vignetteStrength: 0.3 },
  'P1 Green': { scanlineIntensity: 0.35, blurRadius: 0.2, bloomIntensity: 0.35, afterglowStrength: 0.6, tintMode: 2, maskType: 1, maskIntensity: 0.15, curvatureAmount: 0.25, vignetteStrength: 0.3 },
  Crisp: { scanlineIntensity: 0.15 },
  'Warm Glow': { scanlineIntensity: 0.25, blurRadius: 0.3, bloomIntensity: 0.4, afterglowStrength: 0.7, afterglowDecaySpeed: 3.5, maskType: 2, maskIntensity: 0.2, vignetteStrength: 0.15 },
  'Old TV': { scanlineIntensity: 0.5, scanlineWidth: 0.6, blurRadius: 0.4, bloomIntensity: 0.3, afterglowStrength: 0.3, maskType: 3, maskIntensity: 0.35, curvatureAmount: 0.5, vignetteStrength: 0.4 },
  Arcade: { scanlineIntensity: 0.35, blurRadius: 0.2, bloomIntensity: 0.5, maskType: 1, maskIntensity: 0.25, curvatureAmount: 0.2, vignetteStrength: 0.15 },
};
for (const k of Object.keys(PRESETS)) PRESETS[k] = { ...BASE, ...PRESETS[k] };

/** Built-in presets, the user's changes to them, and the user's own presets. */
class Presets {
  constructor() { const s = settings.presets ?? {}; this.custom = s.custom ?? {}; this.changed = s.changed ?? {}; this.selected = s.selected ?? 'Clean'; if (!this.names().includes(this.selected)) this.selected = 'Clean'; }
  names() { return [...Object.keys(PRESETS), ...Object.keys(this.custom)]; }
  get(name = this.selected) { return { ...BASE, ...(this.custom[name] ?? this.changed[name] ?? PRESETS[name]) }; }
  persist() { save('presets', { custom: this.custom, changed: this.changed, selected: this.selected }); }
  update(values) { (this.custom[this.selected] ? this.custom : this.changed)[this.selected] = values; this.persist(); }
}

const SLIDERS = [
  ['Scanlines', ['scanlineIntensity', 'Intensity'], ['scanlineWidth', 'Width']],
  ['Blur & Bloom', ['blurRadius', 'Blur'], ['bloomIntensity', 'Bloom Intensity'], ['bloomRadius', 'Bloom Radius']],
  ['Tint', ['tintMode', 'Type', ['None', 'Amber', 'Green', 'Monochrome']], ['tintStrength', 'Strength']],
  ['Phosphor Mask', ['maskType', 'Type', ['None', 'Aperture Grille', 'Shadow Mask', 'Slot Mask']], ['maskIntensity', 'Intensity']],
  ['Screen Shape', ['curvatureAmount', 'Curvature'], ['vignetteStrength', 'Vignette']],
  ['Afterglow', ['afterglowStrength', 'Strength'], ['afterglowDecaySpeed', 'Decay Speed', 1, 15]],
];

export class Inspector {
  constructor(root, { onCrt, onVolume, onBalance, onStrip, onStreams }) {
    this.onCrt = onCrt; this.onStreams = onStreams; this.presets = new Presets();
    this.info = h('div.scroll'); this.prefs = h('div.scroll', { hidden: true });
    this.tabs = ['Device Info', 'App Settings'].map((t, i) => h('button', { role: 'tab', onclick: () => this.show(i) }, t));
    root.replaceChildren(h('div.tabs', { role: 'tablist' }, this.tabs), this.info, this.prefs);
    this.buildInfo(); this.buildPrefs({ onVolume, onBalance, onStrip });
    this.show(0); this.onCrt(this.presets.get());
  }

  show(i) { this.tabs.forEach((t, k) => { t.ariaSelected = String(k === i); }); this.info.hidden = i !== 0; this.prefs.hidden = i !== 1; }
  setMode(viewer) { this.tabs[0].parentElement.hidden = viewer; this.show(viewer ? 1 : 0); }

  // ---- Device tab ----

  buildInfo() {
    this.facts = h('dl.facts'); this.streamState = h('dd'); this.fps = h('dd', '0 fps'); this.streamButton = h('button', { onclick: () => this.onStreams() });
    this.drives = h('div'); this.configs = h('div');
    this.search = h('input.grow', { type: 'search', placeholder: 'Search settings…', oninput: () => this.filter() });
    this.info.append(h('h3', 'Device'), this.facts,
      h('h3', 'Streams'), h('dl.facts', {}, h('dt', 'Status'), this.streamState, h('dt', 'Video FPS'), this.fps), h('div.row', {}, this.streamButton),
      h('h3', 'Drives'), this.drives,
      h('h3', 'Configuration'), h('div.row', {}, this.search, iconButton('refresh', 'Refresh all device data', () => this.refresh()), iconButton('chip', 'Save configuration to flash', attempt(() => this.flash()))), this.configs);
  }

  connected(info) {
    this.setInfo(info); this.search.value = ''; this.drives.replaceChildren(); this.configs.replaceChildren(); this.loaded = false; this.generation = (this.generation ?? 0) + 1;
  }
  setInfo(info) {
    const rows = [['Product', info.product], ['Firmware', info.firmware_version && `v${String(info.firmware_version).replace(/^v/i, '')}`], ['FPGA', info.fpga_version], ['Core', info.core_version], ['Hostname', info.hostname]];
    this.facts.replaceChildren(...rows.filter(([, v]) => v).flatMap(([k, v]) => [h('dt', k), h('dd', String(v))]));
  }
  /** Reads drives and settings once the panel is first visible. */
  ensure() { if (!this.loaded) { this.loaded = true; this.refresh(); } }
  refresh() { this.loadDrives(); this.loadConfigs(); }
  setStreams(on, fps) { this.streamState.textContent = on ? 'Active' : 'Inactive'; this.streamState.className = on ? 'ok' : ''; this.fps.textContent = `${fps} fps`; this.streamButton.textContent = on ? 'Stop Streams' : 'Start Streams'; }

  async loadDrives() {
    let drives; try { drives = await api('drives'); } catch { return; }
    this.drives.replaceChildren(...['a', 'b'].map((id) => {
      const d = drives[id]; const file = d?.image_file ?? '';
      const text = !d ? '—' : !d.enabled ? 'Disabled' : file ? file.split('/').pop() : 'Empty';
      return h('div.drive', {}, icon('drive'), h('b', `${id.toUpperCase()}:`), d?.type && h('span.dim', `[${d.type}]`), h(`span.img${file && d.enabled ? '' : '.dim'}`, { title: file }, text),
        d?.enabled && file && iconButton('eject', `Eject drive ${id.toUpperCase()}`, attempt(async () => { await api('eject', id); await this.loadDrives(); })));
    }));
  }

  async loadConfigs() {
    const gen = this.generation = (this.generation ?? 0) + 1;
    this.configs.replaceChildren(h('p.dim', 'Loading configuration…')); this.cats = [];
    try {
      const names = await api('configCategories');
      for (const name of names) {
        const items = await api('configCategory', name);
        if (gen !== this.generation) return;
        const rows = Object.keys(items).sort((a, b) => a.localeCompare(b)).map((k) => this.setting(name, k, items[k]));
        const el = h('details.cat', {}, h('summary', `${name} (${rows.length})`), rows.map((r) => r.el));
        this.cats.push({ name, el, rows }); this.configs.lastChild.before(el);
      }
      this.configs.lastChild.remove(); this.filter();
    } catch (e) { if (gen === this.generation) { this.configs.lastChild.textContent = `Could not load the configuration: ${e.message}`; this.configs.lastChild.className = 'error'; } }
  }

  setting(category, name, value) {
    const row = { name, value: String(value ?? '') };
    const show = () => { const b = h('button', { title: 'Click to change', onclick: () => edit(b) }, row.value || '—'); return b; };
    const put = async (v, control) => {
      if (v === row.value) return;
      const old = row.value; row.value = v;
      try { await api('setConfig', category, name, v); } catch (e) {
        row.value = old; if (control) control.value = old;
        row.el.classList.add('bad'); setTimeout(() => row.el.classList.remove('bad'), 1000); toast(`${name}: ${e.message}`, { bad: true });
      }
    };
    const edit = async (b) => {
      b.textContent = 'Loading…';
      let d; try { d = await api('configItem', category, name); } catch (e) { fail(e); b.replaceWith(show()); return; }
      if (d.current !== undefined) row.value = String(d.current);
      let control;
      const done = () => { if (control.isConnected) control.replaceWith(show()); };
      if (Array.isArray(d.values) && d.values.length) {
        control = h('select', { ariaLabel: name }, d.values.map((v) => h('option', String(v)))); control.value = row.value;
        control.addEventListener('change', () => put(control.value, control));
      } else {
        const numeric = Number.isInteger(d.min) && Number.isInteger(d.max);
        control = h('input', { type: numeric ? 'number' : 'text', ariaLabel: name, spellcheck: false, ...(numeric && { min: d.min, max: d.max }) }); control.value = row.value;
        control.addEventListener('change', () => { if (control.checkValidity() && !(numeric && control.value === '')) put(control.value, control); else { toast(`${name} must be between ${d.min} and ${d.max}.`, { bad: true }); control.value = row.value; } });
      }
      if (d.default !== undefined) control.title = `Default: ${d.default}`;
      control.addEventListener('blur', () => setTimeout(done));
      control.addEventListener('keydown', (e) => { if (e.key === 'Enter') control.blur(); if (e.key === 'Escape') { control.value = row.value; control.blur(); } });
      b.replaceWith(control); control.focus();
    };
    row.el = h('div.setting', {}, h('span', name), show());
    return row;
  }

  filter() {
    const q = this.search.value.trim().toLowerCase();
    for (const c of this.cats ?? []) {
      const whole = c.name.toLowerCase().includes(q); let any = false;
      for (const r of c.rows) { const hit = !q || r.name.toLowerCase().includes(q) || r.value.toLowerCase().includes(q); any ||= hit; r.hit = hit; }
      for (const r of c.rows) r.el.hidden = !(r.hit || (!any && whole));
      c.el.hidden = !(any || whole);
      if (q && !this.searching) c.was = c.el.open;
      c.el.open = q ? any || whole : this.searching ? !!c.was : c.el.open;
    }
    this.searching = !!q;
  }

  async flash() { if (await confirm('Save to Flash?', 'This writes the current configuration to the memory of the device, so it stays after power off.', 'Save')) { await api('saveConfig'); toast('Configuration saved to flash'); } }

  // ---- Settings tab ----

  buildPrefs({ onVolume, onBalance, onStrip }) {
    this.volume = slider('Volume', 0, 1, settings.volume ?? 0.2, onVolume); this.select = h('select.grow', { ariaLabel: 'CRT preset', onchange: () => { this.presets.selected = this.select.value; this.presets.persist(); this.applied(); } });
    this.reset = h('button', { onclick: () => { delete this.presets.changed[this.presets.selected]; this.presets.persist(); this.applied(); } }, 'Reset');
    this.del = h('button', { onclick: attempt(async () => { if (!await confirm(`Delete preset ${this.presets.selected}?`, '', 'Delete')) return; delete this.presets.custom[this.presets.selected]; this.presets.selected = 'Clean'; this.presets.persist(); this.applied(); }) }, 'Delete');
    this.controls = {};
    const groups = SLIDERS.flatMap(([title, ...rows]) => [h('h4', title), ...rows.map(([key, label, a, b]) => {
      const set = (v) => { this.presets.update({ ...this.presets.get(), [key]: v }); this.applied(true); };
      this.controls[key] = Array.isArray(a) ? choice(label, a, 0, set) : slider(label, a ?? 0, b ?? 1, 0, set);
      return this.controls[key];
    })]);
    const strip = { bg: 0.35, button: 0.6, tint: 0, ...settings.strip };
    const setStrip = (k) => (v) => { strip[k] = v; save('strip', { ...strip }); onStrip(strip); };
    onStrip(strip);
    this.prefs.append(h('h3', 'Audio'), this.volume, slider('Balance', -1, 1, settings.balance ?? 0, onBalance),
      h('h3', 'CRT Preset'), h('div.row', {}, this.select, h('button', { onclick: attempt(() => this.saveAs()) }, 'Save As…'), this.reset, this.del), ...groups,
      h('div.toolbox-only', {}, h('h3', 'Keyboard Overlay'), slider('Background', 0, 1, strip.bg, setStrip('bg')), slider('Buttons', 0, 1, strip.button, setStrip('button')), choice('Tint Color', ['White', 'Green', 'Amber'], strip.tint, setStrip('tint'))));
    this.applied();
  }

  async saveAs() {
    const r = await ask({ title: 'Save Preset', ok: 'Save', fields: [{ name: 'name', label: 'Preset name' }] }); const name = r?.name.trim(); if (!name) return;
    if (PRESETS[name] || name === '__proto__') throw new Error('That name belongs to a built-in preset.');
    if (this.presets.custom[name] && !await confirm(`Replace preset ${name}?`, '', 'Replace')) return;
    const values = this.presets.get();
    // The changes now live in the new preset; the built-in one goes back to normal.
    delete this.presets.changed[this.presets.selected];
    this.presets.custom[name] = values; this.presets.selected = name; this.presets.persist(); this.applied();
  }

  applied(fromControl) {
    const p = this.presets; const values = p.get();
    this.select.replaceChildren(...p.names().map((n) => h('option', { value: n, selected: n === p.selected }, p.changed[n] ? `${n} *` : n)));
    this.reset.hidden = !p.changed[p.selected]; this.del.hidden = !p.custom[p.selected];
    if (!fromControl) for (const [k, c] of Object.entries(this.controls)) c.set(values[k]);
    this.onCrt(values);
  }
}
