// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

'use strict';
const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, Menu, powerSaveBlocker, safeStorage, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { ApiClient } = require('./api');
const { FtpClient } = require('./ftp');
const { StreamReceiver } = require('./streams');
const scanner = require('./scanner');

const HTTP_PORT = Number(process.env.C64_HTTP_PORT) || 80; // overridden only by the tests
const FTP_PORT = Number(process.env.C64_FTP_PORT) || 21;
const TITLE = 'C64 Ultimate Toolbox';
const RENDERER = path.join(__dirname, '..', 'renderer');

if (process.env.C64_USER_DATA) app.setPath('userData', process.env.C64_USER_DATA);
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// ---- Settings -------------------------------------------------------------

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = {};
let saveTimer = null;

function loadSettings() {
  try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { settings = {}; }
}
function writeSettings() {
  clearTimeout(saveTimer); saveTimer = null;
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(`${settingsFile()}.tmp`, JSON.stringify(settings, null, 2));
    fs.renameSync(`${settingsFile()}.tmp`, settingsFile());
  } catch (e) { console.error('Cannot save settings:', e.message); }
}
function setSetting(key, value) {
  settings[key] = value;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeSettings, 400);
}

function savedPassword(ip) {
  const v = settings.passwords?.[ip];
  try { return v ? safeStorage.decryptString(Buffer.from(v, 'base64')) : null; } catch { return null; }
}
function rememberDevice(ip, name, password, save) {
  const passwords = { ...settings.passwords };
  if (password && save && safeStorage.isEncryptionAvailable()) passwords[ip] = safeStorage.encryptString(password).toString('base64');
  else delete passwords[ip];
  setSetting('passwords', passwords);
  setSetting('recent', [{ ip, name }, ...(settings.recent || []).filter((r) => r.ip !== ip)].slice(0, 8));
}

// ---- Sessions: one per window ---------------------------------------------

const sessions = new Map(); // webContents.id -> Session

class Session {
  constructor(win) { this.win = win; this.mode = null; this.recording = null; }

  send(channel, ...args) { if (!this.win.isDestroyed()) this.win.webContents.send(channel, ...args); }

  async receive(videoPort, audioPort, search) {
    this.receiver = new StreamReceiver({
      onFrame: (data, height) => this.send('frame', data, height),
      onAudio: (data) => this.send('audio', data),
    });
    this.ports = await this.receiver.start(videoPort, audioPort, { search });
  }

  async connect({ ip, password, save }) {
    if (this.mode) await this.disconnect();
    ip = String(ip).trim();
    if (!/^[A-Za-z0-9.-]+$/.test(ip)) throw new Error('Enter a valid IP address or host name.');
    const pw = password || savedPassword(ip);
    const api = new ApiClient(ip, pw, HTTP_PORT);
    let info;
    try { info = await api.info(6000); } catch (e) {
      api.close();
      if (e.status === 403) throw Object.assign(new Error(password ? 'Incorrect password' : 'This device needs a password.'), { code: 'PASSWORD' });
      throw e;
    }
    await this.receive(11000, 11001, true).catch((e) => { api.close(); throw e; });
    Object.assign(this, { api, ip, info, mode: 'toolbox', ftp: new FtpClient(ip, pw, FTP_PORT) });
    // Keep an already saved password when reconnecting without typing it again.
    rememberDevice(ip, info.hostname || info.product, pw, password ? save : true);
    this.win.setTitle(`${info.product} — ${info.hostname}`);
    return { info, ip, ports: this.ports };
  }

  async listen({ videoPort, audioPort }) {
    if (this.mode) await this.disconnect();
    for (const p of [videoPort, audioPort]) if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error('Ports must be between 1024 and 65535.');
    if (videoPort === audioPort) throw new Error('Video and audio need different ports.');
    await this.receive(videoPort, audioPort, false);
    this.mode = 'viewer';
    setSetting('viewerPorts', { videoPort, audioPort });
    this.win.setTitle('C64 Ultimate Viewer');
    return { ports: this.ports };
  }

  async streams(on) {
    if (on) {
      const local = await scanner.addressTowards(this.ip);
      if (!local) throw new Error('This PC has no network address.');
      try {
        await this.api.startStream('video', local, this.ports.videoPort);
        await this.api.startStream('audio', local, this.ports.audioPort);
      } catch (e) {
        if (e.status === 500) throw new Error('Unable to start streams. Make sure your Ultimate device is connected to Ethernet.');
        if (/Host Resolve/.test(e.message)) throw new Error('The device could not reach this PC to start the streams. If the device is connected by both Wi-Fi and Ethernet, turn its Wi-Fi off: streaming only works over Ethernet.');
        throw e;
      }
      this.blocker ??= powerSaveBlocker.start('prevent-display-sleep');
      this.streaming = true;
    } else {
      await this.api.stopStream('video');
      await this.api.stopStream('audio');
      this.streaming = false;
      this.allowSleep();
    }
  }

  allowSleep() { if (this.blocker != null) powerSaveBlocker.stop(this.blocker); this.blocker = null; }

  async disconnect() {
    const { api, ftp, receiver, mode, streaming } = this;
    this.mode = null; this.streaming = false; this.api = null; this.ftp = null; this.receiver = null;
    this.allowSleep();
    await this.endRecording();
    receiver?.stop();
    ftp?.close();
    if (mode === 'toolbox') {
      if (streaming) {
        const stop = (async () => { await api.stopStream('video'); await api.stopStream('audio'); })().catch(() => {});
        await Promise.race([stop, new Promise((r) => { setTimeout(r, 2000); })]);
      }
      api.close();
    }
    if (!this.win.isDestroyed()) this.win.setTitle(TITLE);
  }

  async endRecording() {
    const r = this.recording; this.recording = null;
    if (r) { await r.queue.catch(() => {}); await r.file.close().catch(() => {}); }
    return r?.path ?? null;
  }
}

// ---- Commands the window may call -----------------------------------------

const API_METHODS = new Set(['info', 'runData', 'runPath', 'drives', 'mount', 'eject', 'createImage', 'configCategories', 'configCategory',
  'configItem', 'setConfig', 'saveConfig', 'machine', 'readMem', 'writeMem', 'writeByte', 'input', 'typeCommand']);
const FTP_METHODS = new Set(['list', 'mkdir', 'remove', 'rename']);

const stamp = () => {
  const d = new Date(); const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
};
async function captureFile(kind, ext) {
  const dir = path.join(process.env.C64_CAPTURE_DIR || app.getPath(kind), TITLE);
  await fsp.mkdir(dir, { recursive: true });
  const base = path.join(dir, `C64 ${stamp()}`);
  let file = `${base}.${ext}`;
  for (let i = 2; fs.existsSync(file); i++) file = `${base} (${i}).${ext}`;
  return file;
}
const captures = new Set();

const commands = {
  env: () => ({
    settings: Object.fromEntries(Object.entries(settings).filter(([k]) => k !== 'passwords')),
    passwordFor: Object.keys(settings.passwords || {}),
    addresses: scanner.localAddresses().map((a) => a.address), version: app.getVersion(), noScan: !!process.env.C64_NO_SCAN,
  }),
  setSetting: (s, key, value) => { if (key !== 'passwords') setSetting(String(key), value); },
  forget: (s, ip) => {
    setSetting('recent', (settings.recent || []).filter((r) => r.ip !== ip));
    const p = { ...settings.passwords }; delete p[ip]; setSetting('passwords', p);
  },
  scan: (s) => scanner.scan((d) => s.send('device', d)),
  connect: (s, o) => s.connect(o),
  listen: (s, o) => s.listen(o),
  disconnect: (s) => s.disconnect(),
  streams: (s, on) => { need(s); return s.streams(on); },

  api: (s, method, ...args) => {
    need(s);
    if (!API_METHODS.has(method)) throw new Error('Unknown command');
    return s.api[method](...args);
  },
  ftp: (s, method, ...args) => {
    need(s);
    if (!FTP_METHODS.has(method)) throw new Error('Unknown command');
    return s.ftp[method](...args);
  },
  readText: async (s, remote) => {
    need(s);
    const data = await s.ftp.download(remote);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { return data.toString('latin1'); }
  },
  download: async (s, remote, name) => {
    need(s);
    const r = await dialog.showSaveDialog(s.win, { defaultPath: path.join(app.getPath('downloads'), name.replace(/[<>:"/\\|?*]/g, '_')) });
    if (r.canceled) return null;
    await fsp.writeFile(r.filePath, await s.ftp.download(remote));
    return r.filePath;
  },
  upload: async (s, dir, paths) => { need(s); await s.ftp.upload(paths, dir, (p) => s.send('upload', p)); },
  pickUpload: async (s, folders) => {
    const r = await dialog.showOpenDialog(s.win, { properties: [folders ? 'openDirectory' : 'openFile', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  },
  runLocal: async (s, file) => {
    need(s);
    if (!file) {
      const r = await dialog.showOpenDialog(s.win, { properties: ['openFile'], filters: [{ name: 'C64 programs', extensions: ['prg', 'crt', 'sid', 'mod'] }] });
      if (r.canceled) return null;
      [file] = r.filePaths;
    }
    await s.api.runData(path.extname(file).slice(1).toLowerCase(), await fsp.readFile(file));
    return path.basename(file);
  },

  openBasic: async (s) => {
    const r = await dialog.showOpenDialog(s.win, { properties: ['openFile'], filters: [{ name: 'BASIC programs', extensions: ['bas', 'txt'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled) return null;
    s.basicFile = r.filePaths[0];
    return { name: path.basename(s.basicFile), text: (await fsp.readFile(s.basicFile, 'utf8')).replace(/\r\n/g, '\n') };
  },
  saveBasic: async (s, text, as) => {
    if (as || !s.basicFile) {
      const r = await dialog.showSaveDialog(s.win, { defaultPath: s.basicFile || 'program.bas', filters: [{ name: 'BASIC programs', extensions: ['bas'] }] });
      if (r.canceled) return null;
      s.basicFile = r.filePath;
    }
    await fsp.writeFile(s.basicFile, text, 'utf8');
    return path.basename(s.basicFile);
  },
  newBasic: (s) => { s.basicFile = null; },

  screenshot: async (s, png) => { const f = await captureFile('pictures', 'png'); await fsp.writeFile(f, Buffer.from(png)); captures.add(f); return f; },
  recordStart: async (s, ext) => {
    if (s.recording) throw new Error('Already recording');
    const f = await captureFile('videos', ext === 'mp4' ? 'mp4' : 'webm');
    s.recording = { path: f, file: await fsp.open(f, 'w'), queue: Promise.resolve() };
    captures.add(f);
    return f;
  },
  recordData: (s, chunk) => {
    const r = s.recording; if (!r) return undefined;
    r.queue = r.queue.then(() => r.file.write(Buffer.from(chunk)));
    return r.queue.then(() => undefined);
  },
  recordStop: (s) => s.endRecording(),
  reveal: (s, file) => { if (captures.has(file)) shell.showItemInFolder(file); },

  copy: (s, text) => clipboard.writeText(String(text)),
  clipboardText: () => clipboard.readText(),
  confirm: async (s, { title, message, button }) => {
    const r = await dialog.showMessageBox(s.win, { type: 'warning', title: TITLE, message: title, detail: message, buttons: [button || 'OK', 'Cancel'], defaultId: 0, cancelId: 1, noLink: true });
    return r.response === 0;
  },
  fullscreen: (s) => s.win.setFullScreen(!s.win.isFullScreen()),
  newWindow: () => { createWindow(); },
  website: () => shell.openExternal('https://github.com/amiantos/c64-ultimate-toolbox'),
};

function need(s) { if (s.mode !== 'toolbox') throw Object.assign(new Error('Not connected'), { code: 'DISCONNECTED' }); }

ipcMain.handle('call', async (event, name, ...args) => {
  const session = sessions.get(event.sender.id);
  if (!session || !Object.hasOwn(commands, name)) return { error: { message: 'Unknown command' } };
  // Errors lose their code when thrown across IPC, so they travel as data.
  try { return { value: await commands[name](session, ...args) }; } catch (e) { return { error: { message: e.message, code: e.code } }; }
});

// ---- Windows --------------------------------------------------------------

function createWindow() {
  const b = settings.windowBounds || {};
  const win = new BrowserWindow({
    width: b.width || 1280, height: b.height || 820, minWidth: 860, minHeight: 560,
    title: TITLE, backgroundColor: '#17171c', show: false, icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
  });
  const { id } = win.webContents;
  const session = new Session(win);
  sessions.set(id, session);
  win.on('page-title-updated', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('enter-full-screen', () => session.send('fullscreen', true));
  win.on('leave-full-screen', () => session.send('fullscreen', false));
  win.once('ready-to-show', () => { if (b.maximized) win.maximize(); win.show(); });
  let closing = false;
  win.on('close', async (e) => {
    if (closing) return;
    e.preventDefault(); closing = true;
    setSetting('windowBounds', { ...win.getNormalBounds(), maximized: win.isMaximized() });
    // Lets the window finish a recording and let go of held keys, then stops the streams.
    await Promise.race([
      new Promise((r) => { ipcMain.once(`closed-${id}`, r); session.send('closing', `closed-${id}`); }),
      new Promise((r) => { setTimeout(r, 2000); }),
    ]);
    await session.disconnect();
    sessions.delete(id);
    writeSettings();
    win.destroy();
  });
  win.loadURL('app://toolbox/index.html');
  if (process.env.C64_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' });
  return win;
}

app.whenReady().then(() => {
  loadSettings();
  Menu.setApplicationMenu(null); // shortcuts are handled by the window, so none can reach the C64 by accident
  protocol.handle('app', (req) => {
    const file = path.normalize(path.join(RENDERER, decodeURIComponent(new URL(req.url).pathname)));
    if (!file.startsWith(RENDERER + path.sep)) return new Response('', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
