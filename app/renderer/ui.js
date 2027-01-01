// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

/** Calls a command of the main process; its errors arrive with their code. */
export async function call(name, ...args) {
  const r = await window.host.call(name, ...args);
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
  return r.value;
}
export const api = (method, ...args) => call('api', method, ...args);
export const ftp = (method, ...args) => call('ftp', method, ...args);

export const settings = {};
export function save(key, value) { settings[key] = value; call('setSetting', key, value); }

/** Creates an element: h('button.primary', { onclick }, 'Text', child). */
export function h(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props instanceof Node || typeof props !== 'object' || props === null) { children.unshift(props); props = {}; }
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const ICONS = {
  sidebar: 'M3 4h18v16H3zM9 4v16', inspector: 'M3 4h18v16H3zM15 4v16', pause: 'M8 5v14M16 5v14', play: 'M7 4l13 8-13 8z',
  reset: 'M4 4v6h6M4.5 10a8 8 0 1 1-.5 4', reboot: 'M20 4v5h-5M4 20v-5h5M19.5 9A8 8 0 0 0 5 7.500M4.500 15A8 8 0 0 0 19 16.500', power: 'M12 3v9M6.500 6.500a8 8 0 1 0 11 0',
  edit: 'M4 20h4L20 8l-4-4L4 16zM13 7l4 4', runfile: 'M6 3h8l5 5v13H6zM10 11l5 3.500-5 3.500z', keyboard: 'M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10',
  joystick: 'M7 8h10a5 5 0 0 1 5 5v1a4 4 0 0 1-7 2.500H9A4 4 0 0 1 2 14v-1a5 5 0 0 1 5-5zM7 11v4M5 13h4M16 12h.01M18 14h.01',
  mouse: 'M12 3a6 6 0 0 1 6 6v6a6 6 0 0 1-12 0V9a6 6 0 0 1 6-6zM12 7v4', camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 9.500a3.500 3.500 0 1 0 .01 0z',
  record: 'M12 5a7 7 0 1 0 .01 0zM12 9a3 3 0 1 0 .01 0z', stop: 'M6 6h12v12H6z', debug: 'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4', chevron: 'M8 5l8 7-8 7', down: 'M5 8l7 8 7-8',
  folder: 'M3 6h6l2 2h10v11H3z', file: 'M6 3h8l5 5v13H6zM14 3v5h5', refresh: 'M20 4v5h-5M19.500 9A8 8 0 1 0 20 14', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', newfolder: 'M3 6h6l2 2h10v11H3zM12 11v5M9.500 13.500h5',
  eject: 'M5 15l7-9 7 9zM5 19h14', drive: 'M3 5h18v14H3zM7 9h10M16 15h.01', chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4', menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', volume: 'M4 9h4l5-4v14l-5-4H4zM16.500 9a4 4 0 0 1 0 6', muted: 'M4 9h4l5-4v14l-5-4H4zM17 10l4 4M21 10l-4 4', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', unplug: 'M15 4h5v16h-5M4 12h11M8 8l-4 4 4 4', c64: 'M3 8h18v10H3zM6 11h9M6 14h9M18 11v3',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svg.namespaceURI, 'path'); p.setAttribute('d', ICONS[name]); svg.append(p);
  return svg;
}
export const iconButton = (name, label, onclick, cls = '') => h(`button.icon${cls}`, { title: label, ariaLabel: label, onclick, type: 'button' }, icon(name));

export function toast(text, { bad = false, action, run } = {}) {
  const t = h(`div.toast${bad ? '.bad' : ''}`, {}, h('span', text), action && h('button', { onclick: () => { run(); t.remove(); } }, action));
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), bad ? 9000 : 5000);
}
export const fail = (e) => toast(e.message, { bad: true });

/** Runs an action and shows its error, if any. */
export const attempt = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { fail(e); return undefined; } };

let openMenu = null;
export function closeMenu() { openMenu?.remove(); openMenu = null; }
/** Items: { label, run, checked, disabled }, or null for a separator. */
export function showMenu(items, x, y) {
  closeMenu();
  const back = document.activeElement;
  const m = h('div.menu.local-keys', { role: 'menu' }, items.map((i) => (i ? h(`button${i.checked ? '.checked' : ''}`, { role: 'menuitem', disabled: !!i.disabled, onclick: () => { closeMenu(); back?.focus?.(); i.run(); } }, i.label) : h('hr'))));
  m.addEventListener('keydown', (e) => {
    const b = [...m.querySelectorAll('button:enabled')]; const i = b.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') b[(i + 1) % b.length].focus(); else if (e.key === 'ArrowUp') b[(i + b.length - 1) % b.length].focus();
    else if (e.key === 'Escape') { closeMenu(); back?.focus?.(); } else return;
    e.preventDefault(); e.stopPropagation();
  });
  document.body.append(m); openMenu = m;
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  m.querySelector('button:enabled')?.focus();
}
export function menuUnder(el, items) { const r = el.getBoundingClientRect(); showMenu(items, r.left, r.bottom + 3); }
document.addEventListener('pointerdown', (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }, true);
window.addEventListener('blur', closeMenu);

/**
 * Shows a dialog. Fields: { name, label, type, value, options }. Resolves with the values, or null when cancelled.
 */
export function ask({ title, text, fields = [], ok = 'OK', cancel = 'Cancel', body, wide }) {
  return new Promise((resolve) => {
    const inputs = {};
    const form = h('form', { method: 'dialog' }, h('h2', title), text && h('p', text), body,
      fields.map((f) => {
        const el = f.options ? h('select', {}, f.options.map((o) => h('option', { value: o, selected: o === f.value }, o)))
          : h('input', { type: f.type || 'text', spellcheck: false, ...(f.type === 'checkbox' ? { checked: !!f.value } : { value: f.value ?? '', placeholder: f.placeholder ?? '' }), ...(f.min && { min: f.min, max: f.max }) });
        inputs[f.name] = el;
        return f.type === 'checkbox' ? h('label.check', {}, el, f.label) : h('label.field', {}, h('span', f.label), el);
      }),
      h('footer', {}, h('button.primary', { value: 'ok' }, ok), cancel && h('button', { value: '', formNoValidate: true }, cancel)));
    const d = h(`dialog${wide ? '.wide' : ''}`, {}, form);
    document.body.append(d);
    d.addEventListener('close', () => {
      d.remove();
      resolve(d.returnValue === 'ok' ? Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value])) : null);
    });
    d.showModal();
    const first = Object.values(inputs)[0];
    if (first) { first.focus(); if (first.type === 'text') { const dot = first.value.lastIndexOf('.'); first.setSelectionRange(0, dot > 0 ? dot : first.value.length); } }
  });
}
export const confirm = async (title, text, ok) => (await ask({ title, text, ok })) !== null;

export function slider(label, min, max, value, oninput, step = 0.01) {
  const out = h('output'); const show = (v) => { out.value = Number(v).toFixed(2); };
  const input = h('input', { type: 'range', min, max, step, ariaLabel: label, oninput: () => { show(input.value); oninput(Number(input.value)); } });
  input.value = value; show(value);
  const row = h('div.slider', {}, h('span', label), input, out);
  row.set = (v) => { input.value = v; show(v); };
  return row;
}
export function choice(label, options, index, onchange) {
  const sel = h('select', { ariaLabel: label, onchange: () => onchange(sel.selectedIndex) }, options.map((o) => h('option', o)));
  sel.selectedIndex = index;
  const row = h('div.slider', {}, h('span', label), sel);
  row.set = (i) => { sel.selectedIndex = i; };
  return row;
}
