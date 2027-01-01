// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

'use strict';
const http = require('node:http');

class ApiError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}

const enc = encodeURIComponent;
const hex4 = (n) => n.toString(16).toUpperCase().padStart(4, '0');

const COMMANDS = {
  load: {
    keys: [['l'], ['o'], ['a'], ['d'], ['left_shift', '2'], ['star'], ['left_shift', '2'], ['comma'], ['8'], ['return']],
    petscii: 'LOAD"*",8\r',
  },
  run: { keys: [['r'], ['u'], ['n'], ['return']], petscii: 'RUN\r' },
};

/** REST client for the Ultimate's /v1 API. */
class ApiClient {
  constructor(host, password, port = 80) {
    this.host = host;
    this.port = port;
    this.password = password || null;
    this.agent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  }

  close() { this.agent.destroy(); }

  request(method, path, body, contentType = 'application/octet-stream', timeout = 15000, retried = false) {
    return new Promise((resolve, reject) => {
      const headers = {};
      if (this.password) headers['X-Password'] = this.password;
      if (body) { headers['Content-Type'] = contentType; headers['Content-Length'] = body.length; }
      else if (method !== 'GET') headers['Content-Length'] = 0;
      const req = http.request({ host: this.host, port: this.port, method, path, headers, agent: this.agent, timeout }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('error', reject);
        res.on('end', () => {
          const data = Buffer.concat(chunks);
          if (res.statusCode >= 200 && res.statusCode < 300) return resolve(data);
          let message = `HTTP error ${res.statusCode}`;
          try {
            const { errors } = JSON.parse(data.toString('utf8'));
            if (Array.isArray(errors) && errors.length) message = errors.join(' ');
          } catch { /* no JSON body */ }
          reject(new ApiError(message, `HTTP_${res.statusCode}`, res.statusCode));
        });
      });
      req.on('timeout', () => req.destroy(new ApiError('The device did not respond in time', 'TIMEOUT')));
      req.on('error', (err) => {
        // The device closed an idle keep-alive socket just as it was reused: try once on a new one.
        if (req.reusedSocket && !retried && err.code === 'ECONNRESET') {
          this.request(method, path, body, contentType, timeout, true).then(resolve, reject);
        } else if (err instanceof ApiError) reject(err);
        else reject(new ApiError(`Cannot reach the device (${err.code || err.message})`, err.code || 'NETWORK'));
      });
      req.end(body);
    });
  }

  async json(path, timeout) { return JSON.parse((await this.request('GET', path, null, undefined, timeout)).toString('utf8')); }
  async put(path) { await this.request('PUT', path); }

  info(timeout) { return this.json('/v1/info', timeout); }

  startStream(name, ip, port) { return this.put(`/v1/streams/${name}:start?ip=${ip}:${port}`); }
  stopStream(name) { return this.put(`/v1/streams/${name}:stop`); }

  async runData(type, data) {
    const buf = Buffer.from(data);
    if (type === 'sid') {
      const b = `----c64toolbox${Date.now()}`;
      const body = Buffer.concat([
        Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="upload.sid"\r\nContent-Type: application/octet-stream\r\n\r\n`),
        buf, Buffer.from(`\r\n--${b}--\r\n`),
      ]);
      await this.request('POST', '/v1/runners:sidplay', body, `multipart/form-data; boundary=${b}`);
    } else {
      const ep = { mod: 'modplay', prg: 'run_prg', crt: 'run_crt' }[type];
      if (!ep) throw new ApiError('Unsupported file type', 'TYPE');
      await this.request('POST', `/v1/runners:${ep}`, buf);
    }
  }

  async runPath(runner, path) {
    if (!['run_prg', 'load_prg', 'sidplay', 'modplay', 'run_crt'].includes(runner)) throw new ApiError('Unknown runner', 'TYPE');
    await this.put(`/v1/runners:${runner}?file=${enc(path)}`);
  }

  async drives() {
    const { drives } = await this.json('/v1/drives');
    return Object.assign({}, ...(Array.isArray(drives) ? drives : []));
  }
  mount(drive, path) { return this.put(`/v1/drives/${enc(drive)}:mount?image=${enc(path)}`); }
  eject(drive) { return this.put(`/v1/drives/${enc(drive)}:remove`); }

  async createImage(ext, path, tracks) {
    if (!['d64', 'd71', 'd81', 'dnp'].includes(ext)) throw new ApiError('Unknown image type', 'TYPE');
    const q = ext === 'd64' || ext === 'dnp' ? `?tracks=${Number(tracks)}` : '';
    await this.put(`/v1/files/${enc(path)}:create_${ext}${q}`);
  }

  async configCategories() { return (await this.json('/v1/configs')).categories || []; }
  async configCategory(c) { return (await this.json(`/v1/configs/${enc(c)}`))[c] || {}; }
  async configItem(c, i) { return (await this.json(`/v1/configs/${enc(c)}/${enc(i)}`))[c]?.[i] || {}; }
  setConfig(c, i, v) { return this.put(`/v1/configs/${enc(c)}/${enc(i)}?value=${enc(v)}`); }
  saveConfig() { return this.put('/v1/configs:save_to_flash'); }

  async machine(action) {
    if (!['reset', 'reboot', 'poweroff', 'menu_button', 'pause', 'resume'].includes(action)) throw new ApiError('Unknown action', 'TYPE');
    await this.put(`/v1/machine:${action}`);
  }

  readMem(address, length = 1) { return this.request('GET', `/v1/machine:readmem?address=${hex4(address)}&length=${Number(length)}`); }
  async writeMem(address, data) { await this.request('POST', `/v1/machine:writemem?address=${hex4(address)}`, Buffer.from(data)); }
  /** Single bytes go through PUT, which also works for I/O registers. */
  async writeByte(address, value) {
    await this.put(`/v1/machine:writemem?address=${hex4(address)}&data=${(value & 255).toString(16).toUpperCase().padStart(2, '0')}`);
  }

  /** Sends input events (keyboard, joystick, mouse); returns the mouse reports still queued on the device. */
  async input(events) {
    let data;
    try {
      data = await this.request('POST', '/v1/machine:input', Buffer.from(JSON.stringify({ events })), 'application/json');
    } catch (e) {
      // 404: firmware older than the input API (C64U before 1.2). 501: hardware without it.
      if (e.status === 404 || e.status === 501) throw new ApiError('This device does not support input over the network.', 'INPUT_UNAVAILABLE');
      throw e;
    }
    const reply = JSON.parse(data.toString('utf8') || '{}');
    if (reply.errors?.length) throw new ApiError(reply.errors.join(', '), 'INPUT');
    return reply.mouse?.pending ?? 0;
  }

  async typeCommand(name) {
    const cmd = COMMANDS[name];
    try {
      await this.input(cmd.keys.map((inputs) => ({ kind: 'keyboard', inputs, transition: 'tap' })));
    } catch (e) {
      if (e.code !== 'INPUT_UNAVAILABLE') throw e;
      await this.writeMem(0x0277, Buffer.from(cmd.petscii, 'latin1'));
      await this.writeMem(0x00c6, Buffer.from([cmd.petscii.length]));
    }
  }
}

module.exports = { ApiClient, ApiError };
