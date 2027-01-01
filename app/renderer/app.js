// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

import { h, icon, iconButton, call, api, settings, save, toast, fail, attempt, ask, confirm, menuUnder } from './ui.js';
import { CrtRenderer } from './crt.js';
import { Keyboard, Joystick, Mouse, inputsFor, SPECIAL_KEYS } from './input.js';
import { FileManager } from './files.js';
import { Inspector } from './inspector.js';
import { MemoryBrowser, Monitor, BasicPad } from './dock.js';

const $ = (id) => document.getElementById(id);
const env = await call('env');
Object.assign(settings, env.settings);

// ---- Connection screen ----------------------------------------------------

const found = new Map();
let scanning = false;

const connectUi = (() => {
  const list = h('div.devices'); const recent = h('div.devices'); const error = h('p.error', { role: 'alert' });
  const state = h('span.dim');
  const ip = h('input.grow', { type: 'text', placeholder: '192.168.1.64', spellcheck: false, ariaLabel: 'IP address or host name' });
  const ports = settings.viewerPorts ?? { videoPort: 11000, audioPort: 11001 };
  const port = (v, label) => h('input', { type: 'number', min: 1024, max: 65535, value: v, ariaLabel: label });
  const video = port(ports.videoPort, 'Video port'); const audio = port(ports.audioPort, 'Audio port');
  const recentBox = h('section', {}, h('h2', 'Recent'), recent);
  const toolbox = h('div', {},
    h('section', {}, h('div.row', {}, h('h2.grow', 'Devices on your network'), state), list));
  const manual = h('form', { onsubmit: (e) => { e.preventDefault(); if (ip.value.trim()) connect(ip.value.trim()); } }, h('h2', 'Connect by address'), h('div.row', {}, ip, h('button.primary', { type: 'submit' }, 'Connect')));
  const viewer = h('form', { hidden: true, onsubmit: (e) => { e.preventDefault(); listen(video.valueAsNumber, audio.valueAsNumber); } },
    h('p', `Viewer mode only receives picture and sound. On the C64, open the Ultimate menu, press F1, choose Streams, and send both streams to this PC: ${env.addresses.join(' or ') || 'no network address found'}.`),
    h('div.row', {}, h('label.row', {}, 'Video port', video), h('label.row', {}, 'Audio port', audio), h('button.primary', { type: 'submit' }, 'Listen')));
  const tabs = ['Toolbox', 'Viewer'].map((t, i) => h('button', { role: 'tab', type: 'button', onclick: () => show(i) }, t));
  function show(i) { tabs.forEach((t, k) => { t.ariaSelected = String(k === i); }); toolbox.hidden = manual.hidden = i !== 0; viewer.hidden = i !== 1; recentBox.hidden = i !== 0 || !(settings.recent?.length); error.textContent = ''; }
  $('connect').append(h('div.stripes'), h('div.sheet', {}, h('h1', 'C64 Ultimate Toolbox'), h('div.tabs', { role: 'tablist' }, tabs), error, toolbox, manual, recentBox, viewer,
    h('p', {}, 'Nothing listed? Enable Web Remote Control Service and FTP File Service in the Ultimate menu under Network Services, and connect the C64 by Ethernet.'),
    h('footer.credits', {}, h('div', 'Windows version by CrV3n1'), h('div', {}, 'Modeled on the original ', h('button.link', { type: 'button', onclick: () => call('website') }, 'C64 Ultimate Toolbox for macOS'), ' by amiantos'))));
  show(0);
  return { list, recent, error, state, tabs, show };
})();

function drawDevices() {
  const { list, recent, state } = connectUi;
  state.textContent = scanning ? 'Scanning…' : '';
  const row = (name, sub, onclick, extra) => h('div.item', {}, h('button', { onclick }, icon('c64'), h('span.grow', {}, h('div.name', name), h('div.dim', sub))), extra);
  list.replaceChildren(...(found.size ? [...found.values()].map((d) => row(d.hostname ? `${d.product} — ${d.hostname}` : d.product, h('span', {}, `${d.ip}${d.firmware ? `, firmware ${d.firmware}` : ''}`, d.locked && ', needs a password', !d.ftp && h('span.warn', {}, ', FTP is disabled')), () => connect(d.ip, d.locked)))
    : [h('div.empty', scanning ? 'Looking for Ultimate devices…' : 'No devices found yet.')]));
  recent.replaceChildren(...(settings.recent ?? []).map((r) => row(r.name || r.ip, r.ip, () => connect(r.ip), iconButton('close', `Forget ${r.name || r.ip}`, () => { settings.recent = settings.recent.filter((x) => x.ip !== r.ip); env.passwordFor = env.passwordFor.filter((x) => x !== r.ip); call('forget', r.ip); drawDevices(); }))));
}

async function scanLoop() {
  if (env.noScan) return;
  for (;;) {
    if (!mode && document.visibilityState === 'visible') {
      scanning = true; drawDevices();
      const before = new Set(found.keys()); seen = new Set();
      await call('scan').catch(() => {});
      for (const ip of before) if (!seen.has(ip)) found.delete(ip);
      scanning = false; if (!mode) drawDevices();
    }
    await new Promise((r) => { setTimeout(r, 8000); });
  }
}
let seen = new Set();
window.host.on('device', (d) => { seen.add(d.ip); found.set(d.ip, d); if (!mode) drawDevices(); });

let connecting = false;
async function connect(ip, locked) {
  if (connecting) return;
  connecting = true; $('connect').inert = true; connectUi.error.textContent = '';
  connectUi.state.textContent = `Connecting to ${ip}…`;
  try {
    let creds = {}; let text = '';
    if (locked && !env.passwordFor.includes(ip)) creds = null;
    for (;;) {
      if (creds) {
        try { const r = await call('connect', { ip, ...creds }); if (creds.password && creds.save) env.passwordFor.push(ip); opened('toolbox', r); return; } catch (e) { if (e.code !== 'PASSWORD') throw e; text = creds.password ? 'Incorrect password. Passwords are case-sensitive.' : ''; }
      }
      creds = await ask({ title: 'Password needed', text: text || `${ip} is protected with a network password.`, ok: 'Connect', fields: [{ name: 'password', label: 'Password', type: 'password' }, { name: 'save', label: 'Save password', type: 'checkbox', value: true }] });
      if (!creds?.password) return;
    }
  } catch (e) { connectUi.error.textContent = e.message; } finally { connecting = false; $('connect').inert = false; if (!mode) drawDevices(); }
}
async function listen(videoPort, audioPort) {
  connectUi.error.textContent = '';
  try { opened('viewer', await call('listen', { videoPort, audioPort })); } catch (e) { connectUi.error.textContent = e.message; }
}

// ---- Device window --------------------------------------------------------

let mode = null; let device = null; let streaming = false; let paused = false; let rebooting = false; let fps = 0; let frames = 0; let lastFrame = 0;
const stage = $('stage'); const screen = $('screen');
const crt = new CrtRenderer(screen);

// Audio
const audio = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
await audio.audioWorklet.addModule('audio-worklet.js');
const player = new AudioWorkletNode(audio, 'c64-audio', { numberOfInputs: 0, outputChannelCount: [2] });
const pan = new StereoPannerNode(audio, { pan: settings.balance ?? 0 }); const gain = new GainNode(audio, { gain: settings.volume ?? 0.2 });
player.connect(pan).connect(gain).connect(audio.destination);
let muted = false;
function setVolume(v, fromSlider) { settings.volume = Math.max(0, Math.min(1, v)); save('volume', settings.volume); muted = false; gain.gain.value = settings.volume; if (!fromSlider) inspector.volume.set(settings.volume); drawStatus(); }
function toggleMute() { muted = !muted; gain.gain.value = muted ? 0 : settings.volume ?? 0.2; drawStatus(); }

window.host.on('audio', (bytes) => { player.port.postMessage(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1).slice()); });
window.host.on('frame', (data, height) => { if (!mode) return; frames++; lastFrame = performance.now(); crt.setFrame(data, height); if (!$('notice').hidden && !rebooting) notice(''); });

// Input
const stopped = (what, need) => (e) => {
  drawToolbar(); drawStatus();
  if (!mode) return;
  if (e.code === 'INPUT_UNAVAILABLE') ask({ title: `${what} forwarding unavailable`, text: `The firmware of this device cannot take ${what.toLowerCase()} input over the network. On a Commodore 64 Ultimate, update to firmware ${need} or newer.`, cancel: null });
  else toast(`${what} forwarding stopped: ${e.message}`, { bad: true });
};
const keyboard = new Keyboard(api, (e) => { $('strip').hidden = true; stopped('Keyboard', '1.2')(e); });
const joystick = new Joystick(api, stopped('Joystick', '1.2'));
const mouse = new Mouse(api, (e) => { document.exitPointerLock(); stopped('Mouse', '1.2.1')(e); }, () => joystick.resend());
const remember = (k, v) => { save(k, { ...settings[k], [device.ip]: v }); };

async function toggleKeyboard() {
  if (!keyboard.enabled && !settings.keyboardInfo) {
    if (!await confirm('Keyboard Forwarding', 'Your key presses go to the C64. Escape is RUN/STOP and Page Up is RESTORE.\n\nOn firmware 1.2 or newer, keys behave like the real keyboard and work in games and the Ultimate menu. Older firmware uses the KERNAL keyboard buffer, which works in BASIC but not in most games.', 'Enable')) return;
    save('keyboardInfo', true);
  }
  keyboard.enable(!keyboard.enabled); remember('keyboard', keyboard.enabled); $('strip').hidden = !keyboard.enabled; document.activeElement?.blur(); drawToolbar(); drawStatus();
}
function toggleJoystick() {
  if (!joystick.enabled && keyboard.kernal) { joystick.onError({ code: 'INPUT_UNAVAILABLE' }); return; }
  joystick.set({ enabled: !joystick.enabled }); remember('joystick', { on: joystick.enabled, port: joystick.port }); document.activeElement?.blur(); drawToolbar(); drawStatus();
}
async function toggleMouse() {
  if (!mouse.enabled && keyboard.kernal) { mouse.onError({ code: 'INPUT_UNAVAILABLE' }); return; }
  if (!mouse.enabled && !settings.mouseInfo) {
    if (!await confirm('Mouse Forwarding', 'Your mouse becomes a Commodore 1351 mouse in control port 1. Click the picture to capture the pointer, and press Ctrl+Alt to release it.', 'Enable')) return;
    save('mouseInfo', true);
  }
  const on = !mouse.enabled; if (!on) document.exitPointerLock();
  mouse.enable(on); drawToolbar(); drawStatus();
}
const gamepads = () => navigator.getGamepads().filter((g) => g && g.connected && (g.mapping === 'standard' || g.axes.length >= 2));
function joystickMenu(el) {
  const pads = gamepads(); const set = (c) => () => { joystick.set(c); remember('joystick', { on: joystick.enabled, port: joystick.port }); save('joystickKeys', joystick.useKeys); drawToolbar(); drawStatus(); };
  const label = (g) => g.id.replace(/\s*\(.*$/, '') || 'Game controller';
  menuUnder(el, [{ label: 'Send Joystick to C64', checked: joystick.enabled, run: toggleJoystick }, null,
    { label: 'Control Port 1', checked: joystick.port === 1, run: set({ port: 1 }) }, { label: 'Control Port 2', checked: joystick.port === 2, run: set({ port: 2 }) }, null,
    { label: 'Use Arrow Keys and Space', checked: joystick.useKeys, run: set({ useKeys: !joystick.useKeys }) }, null,
    ...(pads.length ? pads.slice(0, 2).map((g, i) => ({ label: `${label(g)} on Port ${i ? 3 - joystick.port : joystick.port}`, disabled: true, run() {} })) : [{ label: 'No game controller found (press a button on it)', disabled: true, run() {} }])]);
}

const SHORTCUTS = { 'ctrl+shift+s': () => screenshot(), 'ctrl+shift+r': () => toggleRecording(), 'ctrl+shift+m': () => toggleMute(), 'ctrl+arrowup': () => setVolume((settings.volume ?? 0.2) + 0.1), 'ctrl+arrowdown': () => setVolume((settings.volume ?? 0.2) - 0.1) };
const pressed = new Set(); // codes sent to the C64, so that their release goes there too

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.altKey && document.pointerLockElement && !e.getModifierState('AltGraph')) { document.exitPointerLock(); e.preventDefault(); return; }
  const altGr = e.getModifierState('AltGraph');
  if (e.key === 'F11') { e.preventDefault(); call('fullscreen'); return; }
  if (e.ctrlKey && !altGr && !e.altKey) {
    const key = `ctrl+${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`;
    if (key === 'ctrl+n') { e.preventDefault(); call('newWindow'); } else if (mode && SHORTCUTS[key] && !(e.target.matches?.('textarea, input') && key.includes('arrow'))) { e.preventDefault(); if (!e.repeat) SHORTCUTS[key](); }
    return;
  }
  if (!mode || e.metaKey || (e.altKey && !altGr) || document.querySelector('dialog[open]') || e.target.closest?.('input, textarea, select, .local-keys')) return;
  if (joystick.key(e.code, true)) { pressed.add(e.code); e.preventDefault(); return; }
  if (!keyboard.enabled) return;
  const inputs = inputsFor(e);
  if (!inputs) return;
  e.preventDefault(); pressed.add(e.code); keyboard.press(inputs, e.code, e.repeat);
}, true);
window.addEventListener('keyup', (e) => {
  if (!pressed.delete(e.code)) return;
  joystick.key(e.code, false); keyboard.release(e.code); e.preventDefault();
}, true);
window.addEventListener('blur', () => { pressed.clear(); keyboard.releaseAll(); joystick.set({ active: false }); document.exitPointerLock(); });
window.addEventListener('focus', () => joystick.set({ active: true }));
// Moving into a text field or the file list must not leave keys held on the C64.
window.addEventListener('focusin', (e) => { if (pressed.size && e.target.closest('input, textarea, select, .local-keys')) { pressed.clear(); keyboard.releaseAll(); joystick.set({ active: false }); joystick.set({ active: true }); } });

screen.addEventListener('mousedown', (e) => {
  document.activeElement?.blur();
  if (!mouse.enabled) return;
  e.preventDefault();
  if (document.pointerLockElement !== screen) { if (e.button === 0) screen.requestPointerLock()?.catch?.(() => {}); } else mouse.button(['left', 'middle', 'right'][e.button] ?? 'left', true);
});
window.addEventListener('mouseup', (e) => { if (document.pointerLockElement === screen) mouse.button(['left', 'middle', 'right'][e.button] ?? 'left', false); });
window.addEventListener('mousemove', (e) => { if (document.pointerLockElement === screen) { const s = 384 / Math.max(1, screen.clientWidth); mouse.move(e.movementX * s, e.movementY * s); } });
window.addEventListener('wheel', (e) => { if (document.pointerLockElement === screen) mouse.scroll(-e.deltaY / 100); }, { passive: true });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) mouse.releaseButtons(); drawStatus(); });
screen.addEventListener('dblclick', () => { if (!mouse.enabled) call('fullscreen'); });
screen.addEventListener('contextmenu', (e) => e.preventDefault());

// Dropping a program on the picture runs it.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());
stage.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (mode === 'toolbox' && f) runLocal(window.host.pathOf(f)); });
const runLocal = attempt(async (path) => { const n = await call('runLocal', path); if (n) { toast(`Started ${n}`); stage.focus(); } });

// Panels
const files = new FileManager($('files'), { onDrives: () => inspector.loadDrives(), onRun: () => document.activeElement?.blur() });
window.host.on('upload', (p) => files.progress(p));
const TINTS = ['#fff', '#6dff7a', '#ffc04d'];
const inspector = new Inspector($('inspector'), {
  onCrt: (s) => crt.setSettings(s), onVolume: (v) => setVolume(v, true), onBalance: (v) => { pan.pan.value = v; save('balance', v); }, onStreams: () => setStreams(!streaming),
  onStrip: (s) => { const { style } = $('strip'); style.setProperty('--strip-bg', s.bg); style.setProperty('--strip-button', s.button); style.setProperty('--strip-tint', TINTS[s.tint]); },
});
let memory; let basic; let debugPane;
$('strip').append(...SPECIAL_KEYS.map((row, i) => h('div', {}, i === 1 && h('button', { onclick: (e) => { e.currentTarget.blur(); machine('menu_button'); } }, 'MENU'), row.map(([label, inputs]) => h('button', { onclick: (e) => { e.currentTarget.blur(); keyboard.tap(inputs); } }, label)))));

const layout = { files: true, inspector: true, dock: null, filesWidth: 290, inspectorWidth: 350, dockHeight: 320, ...settings.layout };
function applyLayout() {
  const toolbox = mode === 'toolbox';
  $('files').hidden = !(toolbox && layout.files); $('inspector').hidden = !layout.inspector; $('dock').hidden = !(toolbox && layout.dock);
  for (const s of document.querySelectorAll('.split')) s.hidden = $(s.dataset.for).hidden;
  $('files').style.width = `${layout.filesWidth}px`; $('inspector').style.width = `${layout.inspectorWidth}px`; $('dock').style.height = `${Math.min(layout.dockHeight, innerHeight - 260)}px`;
  if (toolbox && layout.dock) {
    $('dock').replaceChildren(layout.dock === 'basic' ? basic.el : debugPane);
    if (layout.dock === 'debug' && !memory.data.length) memory.load(0);
  }
  if (toolbox && layout.inspector) inspector.ensure();
  place(); drawToolbar();
}
function setPanel(key, value) { layout[key] = value; save('layout', { ...layout }); applyLayout(); }
for (const s of document.querySelectorAll('.split')) {
  s.addEventListener('pointerdown', (e) => {
    const id = s.dataset.for; const key = { files: 'filesWidth', inspector: 'inspectorWidth', dock: 'dockHeight' }[id]; const from = layout[key]; const x = e.clientX; const y = e.clientY;
    s.setPointerCapture(e.pointerId);
    const move = (m) => { const d = id === 'dock' ? y - m.clientY : id === 'files' ? m.clientX - x : x - m.clientX; layout[key] = Math.round(Math.max(id === 'dock' ? 180 : 220, Math.min(id === 'dock' ? innerHeight - 260 : 620, from + d))); applyLayout(); };
    s.addEventListener('pointermove', move);
    s.addEventListener('lostpointercapture', () => { s.removeEventListener('pointermove', move); save('layout', { ...layout }); }, { once: true });
  });
}
function place() {
  const { clientWidth: w, clientHeight: ht } = stage; if (!w || !ht) return;
  const ratio = 384 / 272; const width = Math.min(w, ht * ratio);
  Object.assign(screen.style, { width: `${Math.round(width)}px`, height: `${Math.round(width / ratio)}px`, left: `${Math.round((w - width) / 2)}px`, top: `${Math.round((ht - width / ratio) / 2)}px` });
}
new ResizeObserver(place).observe(stage);

// Toolbar and status bar
function drawToolbar() {
  if (!mode) return;
  const tool = mode === 'toolbox'; const gap = () => h('span.gap'); const on = (x) => (x ? '.on' : '');
  const stick = iconButton('joystick', 'Send Joystick', toggleJoystick, on(joystick.enabled));
  $('toolbar').replaceChildren(...[
    tool && iconButton('sidebar', 'File Manager', () => setPanel('files', !layout.files), on(layout.files)),
    iconButton('unplug', 'Disconnect', disconnect),
    h('span.title.grow', tool ? `${device.info.product} — ${device.info.hostname}` : `Viewer, ports ${device.ports.videoPort} and ${device.ports.audioPort}`),
    ...(tool ? [
      iconButton(paused ? 'play' : 'pause', paused ? 'Resume' : 'Pause', () => machine(paused ? 'resume' : 'pause')),
      iconButton('reset', 'Reset', () => sure('Reset the C64?', 'The running program is lost.', 'Reset', 'reset')), iconButton('reboot', 'Reboot', () => sure('Reboot the C64 Ultimate?', 'The whole device restarts and reconnects.', 'Reboot', 'reboot')), iconButton('power', 'Power Off', () => sure('Power off the C64 Ultimate?', 'You will have to turn it on again at the device.', 'Power Off', 'poweroff')), gap(),
      iconButton('menu', 'Ultimate Menu', () => machine('menu_button')), iconButton('runfile', 'Run File…', () => runLocal()), gap(),
      iconButton('keyboard', 'Send Keyboard', toggleKeyboard, on(keyboard.enabled)), stick, iconButton('down', 'Joystick options', (e) => joystickMenu(e.currentTarget), '.arrow'), iconButton('mouse', 'Send Mouse', toggleMouse, on(mouse.enabled)), gap(),
    ] : []),
    iconButton('camera', 'Screenshot (Ctrl+Shift+S)', () => screenshot()), iconButton(recorder ? 'stop' : 'record', recorder ? 'Stop Recording (Ctrl+Shift+R)' : 'Record (Ctrl+Shift+R)', () => toggleRecording(), recorder ? '.rec' : ''), iconButton('full', 'Full Screen (F11)', () => call('fullscreen')), gap(),
    tool && iconButton('edit', 'BASIC Scratchpad', () => setPanel('dock', layout.dock === 'basic' ? null : 'basic'), on(layout.dock === 'basic')), tool && iconButton('debug', 'Memory and Monitor', () => setPanel('dock', layout.dock === 'debug' ? null : 'debug'), on(layout.dock === 'debug')),
    iconButton('inspector', 'Inspector', () => setPanel('inspector', !layout.inspector), on(layout.inspector)),
  ].filter(Boolean));
}
function drawStatus() {
  if (!mode) return;
  const locked = document.pointerLockElement === screen;
  $('status').replaceChildren(...[
    recorder && h('span.badge.rec', 'REC'), keyboard.enabled && h('span.badge', { title: keyboard.kernal ? 'Through the KERNAL keyboard buffer' : '' }, keyboard.kernal ? 'KB (BASIC only)' : 'KB'), joystick.enabled && h('span.badge', `JOY ${joystick.port}`), mouse.enabled && h('span.badge', 'MOUSE'),
    h('span.grow', locked ? 'Press Ctrl+Alt to release the mouse' : mouse.enabled ? 'Click the picture to capture the mouse' : ''),
    h('span', muted ? 'Muted' : `Volume ${Math.round((settings.volume ?? 0.2) * 100)}%`), h('span', `${fps} fps`),
  ].filter(Boolean));
  inspector.setStreams(streaming, fps);
}
function notice(t) { $('notice').textContent = t; $('notice').hidden = !t; }

setInterval(() => {
  if (!mode) return;
  fps = frames; frames = 0; drawStatus();
  if (!rebooting && $('notice').hidden && (streaming || mode === 'viewer') && performance.now() - lastFrame > 4000) {
    notice(mode === 'viewer' ? 'Waiting for the video stream…' : 'No picture is arriving.\nIf Windows Firewall asks, allow access for C64 Ultimate Toolbox on your network, then stop and start the streams.');
  }
}, 1000);

function frame(now) {
  if (mode) { crt.render(now); joystick.poll(gamepads()); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Device actions
async function setStreams(on) {
  const session = device;
  try { await call('streams', on); if (device !== session) return; streaming = on; lastFrame = performance.now(); notice(on ? '' : 'The streams are stopped.'); } catch (e) { if (device === session) { notice(e.message); } }
  drawStatus();
}
async function sure(title, text, ok, action) { if (await confirm(title, text, ok)) machine(action); }
async function machine(action) {
  const session = device;
  try {
    await api('machine', action);
    if (device !== session) return;
    if (action === 'pause' || action === 'resume') { paused = action === 'pause'; drawToolbar(); }
    if (action === 'reset') { paused = false; drawToolbar(); }
    if (action === 'poweroff') await disconnect();
    if (action === 'reboot') await reboot(session);
  } catch (e) { fail(e); }
}
async function reboot(session) {
  rebooting = true; streaming = false; paused = false; notice('Waiting for the device to restart…'); drawToolbar(); drawStatus();
  await new Promise((r) => { setTimeout(r, 3000); });
  for (let i = 0; i < 30 && device === session; i++) {
    try { const info = await api('info', 2000); if (device !== session) return; rebooting = false; inspector.setInfo(info); notice(''); await setStreams(true); files.load(files.root); return; } catch { await new Promise((r) => { setTimeout(r, 2000); }); }
  }
  if (device === session) { rebooting = false; notice('The device did not come back online.'); }
}

// Capture
const screenshot = attempt(async () => {
  if (!crt.hasFrame) throw new Error('There is no picture to save yet.');
  const path = await call('screenshot', await crt.screenshot()); toast('Screenshot saved', { action: 'Show in folder', run: () => call('reveal', path) });
});

let recorder = null;
const FORMATS = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.640033,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'];
const toggleRecording = attempt(async () => {
  if (recorder) { await recorder.finish(); return; }
  if (!crt.hasFrame) throw new Error('There is no picture to record yet.');
  const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
  const sound = new MediaStreamAudioDestinationNode(audio); player.connect(sound); // before volume and mute
  const stream = screen.captureStream(); sound.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 16_000_000, audioBitsPerSecond: 192_000 });
  let path; try { path = await call('recordStart', mimeType.includes('mp4') ? 'mp4' : 'webm'); } catch (e) { player.disconnect(sound); throw e; }
  crt.locked = true; // the size must not change while recording
  let writes = Promise.resolve(); let error = null;
  rec.ondataavailable = ({ data }) => { if (data.size) writes = writes.then(async () => call('recordData', await data.arrayBuffer())).catch((e) => { error ??= e; }); };
  const ended = new Promise((r) => { rec.onstop = r; });
  rec.onerror = (e) => { error ??= e.error; };
  const me = { finish: () => { me.done ??= (async () => {
    if (rec.state !== 'inactive') rec.stop();
    await ended; await writes; await call('recordStop');
    stream.getTracks().forEach((t) => t.stop()); player.disconnect(sound); crt.locked = false; if (recorder === me) recorder = null; drawToolbar(); drawStatus();
    if (error) throw error;
    toast('Recording saved', { action: 'Show in folder', run: () => call('reveal', path) });
  })(); return me.done; } };
  ended.then(() => me.finish().catch(fail)); // also when the encoder gives up by itself
  recorder = me; rec.start(1000); drawToolbar(); drawStatus();
});

// Opening and closing
function opened(newMode, info) {
  mode = newMode; device = info; streaming = false; paused = false; rebooting = false; frames = 0; fps = 0; lastFrame = performance.now();
  $('connect').hidden = true; $('device').hidden = false; $('device').classList.toggle('viewer', mode === 'viewer');
  audio.resume(); player.port.postMessage('reset'); notice(mode === 'viewer' ? 'Waiting for the video stream…' : ''); inspector.setMode(mode === 'viewer');
  if (mode === 'toolbox') {
    settings.recent = [{ ip: info.ip, name: info.info.hostname || info.info.product }, ...(settings.recent ?? []).filter((r) => r.ip !== info.ip)].slice(0, 8);
    memory = new MemoryBrowser(); basic ??= new BasicPad({ onRun: () => basic.area.blur() }); debugPane = h('div.debug', {}, memory.el, new Monitor().el);
    keyboard.kernal = false; keyboard.recover = false;
    const j = settings.joystick?.[info.ip]; joystick.useKeys = settings.joystickKeys ?? true; joystick.port = j?.port ?? 2; joystick.set({ enabled: !!j?.on, active: document.hasFocus() });
    keyboard.enable(!!settings.keyboard?.[info.ip]);
    inspector.connected(info.info); files.reset(); files.load(files.root); setStreams(true);
  }
  $('strip').hidden = !(mode === 'toolbox' && keyboard.enabled);
  applyLayout(); drawStatus();
}

/** Lets go of everything held on the C64 and finishes a recording. */
async function release() {
  if (recorder) await recorder.finish().catch(fail);
  document.exitPointerLock(); memory?.stop();
  keyboard.enable(false); joystick.set({ enabled: false });
  await Promise.race([Promise.all([keyboard.running, joystick.running, mouse.enable(false)]), new Promise((r) => { setTimeout(r, 1200); })]);
}
async function disconnect() {
  if (!mode) return;
  await release();
  mode = null; device = null; streaming = false; rebooting = false;
  await call('disconnect').catch(() => {});
  crt.clear(); player.port.postMessage('reset');
  $('device').hidden = true; $('connect').hidden = false; connectUi.show(0); drawDevices();
}
window.host.on('closing', async (channel) => { try { if (mode) await release(); } finally { window.host.closed(channel); } });
window.host.on('fullscreen', (on) => document.body.classList.toggle('fullscreen', on));

drawDevices();
scanLoop();
