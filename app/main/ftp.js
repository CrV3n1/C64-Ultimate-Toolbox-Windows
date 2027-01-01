// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

'use strict';
const net = require('node:net');
const fs = require('node:fs/promises');
const path = require('node:path');

class FtpError extends Error { constructor(message, code) { super(message); this.code = code || 'FTP'; } }

const join = (dir, name) => (dir.endsWith('/') ? dir + name : `${dir}/${name}`);

/** Minimal passive-mode FTP client matching the Ultimate's FTP File Service. Calls are queued. */
class FtpClient {
  constructor(host, password, port = 21) {
    this.host = host; this.port = port; this.password = password || null;
    this.control = null;
    this.chain = Promise.resolve();
  }

  /** One operation at a time on the control connection. */
  enqueue(fn) {
    const run = this.chain.then(async () => {
      if (!this.control) await this.connect();
      return fn();
    });
    this.chain = run.catch(() => {});
    return run;
  }

  close() { this.control?.destroy(); this.control = null; }

  async connect() {
    const sock = net.connect({ host: this.host, port: this.port });
    sock.setNoDelay(true);
    this.control = sock;
    this.buffer = ''; this.replies = []; this.waiting = null; this.multi = null;
    const fail = (message) => {
      if (this.control === sock) this.control = null;
      if (this.control === null && this.waiting) { const w = this.waiting; this.waiting = null; w.reject(new FtpError(message)); }
    };
    sock.on('data', (d) => this.feed(d.toString('utf8')));
    sock.on('error', (e) => fail(`FTP connection failed (${e.code || e.message})`));
    sock.on('close', () => fail('FTP connection closed'));
    try {
      await this.expect(await this.reply(), 220);
      const user = await this.send(`USER ${this.password ? '' : 'anonymous'}`);
      if (user.code === 331) await this.expect(await this.send(`PASS ${this.password ?? 'anonymous@'}`), 230);
      else await this.expect(user, 230);
      await this.send('TYPE I');
    } catch (e) { sock.destroy(); if (this.control === sock) this.control = null; throw e; }
  }

  feed(text) {
    this.buffer += text;
    let i;
    while ((i = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, i).replace(/\r$/, '');
      this.buffer = this.buffer.slice(i + 1);
      const m = /^(\d{3})([ -]?)(.*)$/.exec(line);
      if (this.multi) { if (m && m[1] === this.multi && m[2] !== '-') this.multi = null; else continue; }
      else if (m && m[2] === '-') { this.multi = m[1]; continue; }
      if (!m) continue;
      const reply = { code: Number(m[1]), message: m[3] };
      if (this.waiting) { const w = this.waiting; this.waiting = null; w.resolve(reply); } else this.replies.push(reply);
    }
  }

  reply(timeout = 20000) {
    if (this.replies.length) return Promise.resolve(this.replies.shift());
    if (!this.control) return Promise.reject(new FtpError('Not connected to FTP server'));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting = null; this.close(); reject(new FtpError('FTP server did not respond in time')); }, timeout);
      this.waiting = { resolve: (r) => { clearTimeout(t); resolve(r); }, reject: (e) => { clearTimeout(t); reject(e); } };
    });
  }

  send(command) {
    if (/[\r\n]/.test(command)) return Promise.reject(new FtpError('Invalid character in name'));
    if (!this.control) return Promise.reject(new FtpError('Not connected to FTP server'));
    this.control.write(`${command}\r\n`);
    return this.reply();
  }

  async expect(reply, ...codes) {
    if (!codes.includes(reply.code)) throw new FtpError(`FTP error ${reply.code}: ${reply.message}`, `FTP_${reply.code}`);
    return reply;
  }

  async passive() {
    const r = await this.expect(await this.send('PASV'), 227);
    const n = /(\d+),(\d+),(\d+),(\d+),(\d+),(\d+)/.exec(r.message);
    if (!n) throw new FtpError(`Cannot parse PASV response: ${r.message}`);
    // Use the known host: the device may report an address that is not reachable.
    const sock = net.connect({ host: this.host, port: Number(n[5]) * 256 + Number(n[6]) });
    sock.setTimeout(20000, () => sock.destroy(new FtpError('FTP transfer timed out')));
    sock.on('error', () => {}); // reported through the promises below
    return sock;
  }

  /** Collects everything from a data connection. Listening starts at once so nothing is missed. */
  collect(sock, onProgress) {
    const p = new Promise((resolve, reject) => {
      const chunks = []; let size = 0;
      sock.on('data', (c) => { chunks.push(c); size += c.length; onProgress?.(size); });
      sock.on('end', () => resolve(Buffer.concat(chunks)));
      sock.on('error', (e) => reject(new FtpError(`FTP transfer failed: ${e.message}`)));
      sock.on('close', () => reject(new FtpError('FTP transfer was interrupted')));
    });
    p.catch(() => {});
    return p;
  }

  async retrieve(command, onProgress, prepare) {
    const sock = await this.passive();
    try {
      const data = this.collect(sock, onProgress);
      if (prepare) await prepare();
      await this.expect(await this.send(command), 150, 125);
      const buf = await data;
      await this.expect(await this.reply(), 226, 250);
      return buf;
    } finally { sock.destroy(); }
  }

  list(dir) {
    return this.enqueue(async () => {
      const raw = await this.retrieve('LIST', null, async () => {
        await this.expect(await this.send(`CWD ${dir}`), 250, 200);
        const pwd = /"(.*)"/.exec((await this.send('PWD')).message)?.[1] ?? '/';
        const norm = (p) => p.replace(/\/+$/, '') || '/';
        if (norm(pwd) !== norm(dir)) throw new FtpError(`Unable to navigate to ${dir}`, 'FTP_550');
      });
      return parseList(raw.toString('utf8'), dir);
    });
  }

  simple(command, ...codes) { return this.enqueue(async () => { await this.expect(await this.send(command), ...codes); }); }
  mkdir(p) { return this.simple(`MKD ${p}`, 257); }
  remove(p, isDirectory) { return this.simple(`${isDirectory ? 'RMD' : 'DELE'} ${p}`, 250); }
  rename(from, to) {
    return this.enqueue(async () => {
      await this.expect(await this.send(`RNFR ${from}`), 350);
      await this.expect(await this.send(`RNTO ${to}`), 250);
    });
  }

  download(p, onProgress) { return this.enqueue(() => this.retrieve(`RETR ${p}`, onProgress)); }

  store(p, data) {
    return this.enqueue(async () => {
      const sock = await this.passive();
      try {
        const closed = new Promise((resolve, reject) => {
          sock.on('close', (bad) => (bad ? reject(new FtpError('FTP transfer was interrupted')) : resolve()));
        });
        closed.catch(() => {});
        await this.expect(await this.send(`STOR ${p}`), 150, 125);
        sock.resume();
        sock.end(data);
        await closed;
        await this.expect(await this.reply(60000), 226, 250);
      } finally { sock.destroy(); }
    });
  }

  /** Uploads local files and folders into a remote directory. */
  async upload(localPaths, remoteDir, onProgress) {
    const items = [];
    const walk = async (local, remote) => {
      const st = await fs.stat(local);
      items.push({ local, remote, dir: st.isDirectory() });
      if (st.isDirectory()) for (const n of await fs.readdir(local)) await walk(path.join(local, n), join(remote, n));
    };
    for (const p of localPaths) await walk(p, join(remoteDir, path.basename(p)));
    let done = 0;
    for (const it of items) {
      onProgress?.({ name: path.basename(it.local), done, total: items.length });
      if (it.dir) await this.mkdir(it.remote).catch((e) => { if (!/^FTP_5/.test(e.code)) throw e; }); // may already exist
      else await this.store(it.remote, await fs.readFile(it.local));
      done++;
    }
    onProgress?.({ name: '', done, total: items.length });
  }
}

function parseList(text, parent) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    // drwxr-xr-x 2 owner group 4096 Jan 01 12:00 filename
    const m = /^(\S+)\s+\S+\s+\S+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s(.+)$/.exec(line);
    if (!m || m[3] === '.' || m[3] === '..') continue;
    out.push({ name: m[3], path: join(parent, m[3]), size: Number(m[2]), isDirectory: m[1][0] === 'd' });
  }
  return out.sort((a, b) => (b.isDirectory - a.isDirectory) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

module.exports = { FtpClient, FtpError, parseList };
