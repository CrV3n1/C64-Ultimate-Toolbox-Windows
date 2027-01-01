// A stand-in for a C64 Ultimate: REST API, FTP server, and the UDP video and audio streams.
import http from 'node:http';
import net from 'node:net';
import dgram from 'node:dgram';

export function startMock({ httpPort = 18064, ftpPort = 18021, password = '', oldFirmware = false } = {}) {
  const log = []; const memory = new Uint8Array(65536).map((_, i) => (i * 7) & 255);
  memory.set([...'HELLO FROM THE MOCK'].map((c) => c.charCodeAt(0) & 63), 0x400); memory[0xc6] = 0;
  const files = new Map([['/SD', null], ['/USB2', null], ['/USB2/DEMOS', null], ['/USB2/Cubic Dream.d64', Buffer.alloc(174848, 1)], ['/USB2/Info.txt', Buffer.from('Hello čćž\r\nSecond line')], ['/USB2/game.prg', Buffer.from([1, 8, 0, 0])], ['/USB2/tune.sid', Buffer.alloc(4000)]]);
  const drives = { a: { enabled: true, bus_id: 8, type: '1541', image_file: '' }, b: { enabled: false, bus_id: 9, type: '1541', image_file: '' } };
  const configs = {
    'Audio Mixer': { 'Vol UltiSid 1': { current: '0 dB', values: ['OFF', '-6 dB', '0 dB', '+6 dB'], default: '0 dB' }, 'Vol UltiSid 2': { current: 'OFF', values: ['OFF', '0 dB'], default: '0 dB' } },
    'Drive A Settings': { Drive: { current: 'Enabled', values: ['Disabled', 'Enabled'], default: 'Enabled' }, 'Drive Bus ID': { current: 8, min: 8, max: 11, format: '%d', default: 8 } },
    'Network Settings': { 'Host Name': { current: 'C64-Ultimate-MOCK', default: '' } },
  };
  const streams = {}; const udp = dgram.createSocket('udp4'); const timers = [];

  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
      const body = Buffer.concat(chunks); const url = new URL(req.url, 'http://x'); const raw = url.pathname; const q = url.searchParams;
      const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (password && req.headers['x-password'] !== password) { json({ errors: ['Forbidden.'] }, 403); return; }
      log.push({ method: req.method, url: req.url, body });
      const parts = raw.split('/').slice(1).map(decodeURIComponent); let m;
      if (raw === '/v1/info') json({ product: 'C64 Ultimate', firmware_version: '1.2.1', fpga_version: '122', core_version: '1.49', hostname: 'C64-Ultimate-MOCK', unique_id: 'X', errors: [] });
      else if ((m = /^\/v1\/streams\/(video|audio):(start|stop)$/.exec(raw))) { if (m[2] === 'start') { const [ip, port] = q.get('ip').split(':'); streams[m[1]] = { ip, port: Number(port) }; } else delete streams[m[1]]; json({ errors: [] }); }
      else if (raw === '/v1/drives') json({ drives: Object.entries(drives).map(([k, v]) => ({ [k]: v })), errors: [] });
      else if ((m = /^\/v1\/drives\/([ab]):(mount|remove)$/.exec(raw))) { drives[m[1]].image_file = m[2] === 'mount' ? q.get('image') : ''; json({ errors: [] }); }
      else if (raw === '/v1/configs') json({ categories: Object.keys(configs), errors: [] });
      else if (raw.startsWith('/v1/configs/')) {
        const [, , c, i] = parts;
        if (req.method === 'PUT') { configs[c][i].current = q.get('value'); json({ errors: [] }); } else if (i) json({ [c]: { [i]: configs[c][i] }, errors: [] }); else json({ [c]: Object.fromEntries(Object.entries(configs[c]).map(([k, v]) => [k, v.current])), errors: [] });
      } else if (raw === '/v1/machine:readmem') { const a = parseInt(q.get('address'), 16); const n = Number(q.get('length')); if (a + n > 65536) json({ errors: ['Out of range'] }, 400); else { res.writeHead(200); res.end(Buffer.from(memory.subarray(a, a + n))); } }
      else if (raw === '/v1/machine:writemem') { const a = parseInt(q.get('address'), 16); memory.set(req.method === 'PUT' ? Buffer.from(q.get('data'), 'hex') : body, a); json({ errors: [] }); }
      else if (raw === '/v1/machine:input') { if (oldFirmware) json({ errors: ['Not found'] }, 404); else json({ errors: [], mouse: { pending: 0 } }); }
      else if ((m = /^\/v1\/files\/(.+):create_(d64|d71|d81|dnp)$/.exec(raw))) { files.set(decodeURIComponent(m[1]), Buffer.alloc(1000)); json({ errors: [] }); }
      else if (/^\/v1\/(runners|machine|configs):\w+$/.test(raw)) json({ errors: [] });
      else json({ errors: ['Unknown path'] }, 404);
    });
  });
  server.keepAliveTimeout = 300; // shorter than usual, so that reused sockets go stale like on the device

  const ftp = net.createServer((c) => {
    let cwd = '/'; let data = null; let from = null; let user = '';
    const say = (t) => c.write(`${t}\r\n`); say('220 Ultimate FTP');
    const withData = (fn) => { const d = data; data = null; d.ready.then(fn); };
    const abs = (p) => (p.startsWith('/') ? p : `${cwd === '/' ? '' : cwd}/${p}`);
    c.on('error', () => {});
    c.on('data', (buf) => { for (const line of buf.toString().split('\r\n').filter(Boolean)) {
      const [, cmd, arg] = /^(\S+) ?(.*)$/.exec(line); log.push({ ftp: line });
      if (cmd === 'USER') { user = arg; say('331 Password'); } else if (cmd === 'PASS') say(!password || arg === password ? `230 Hi ${user}` : '530 No');
      else if (cmd === 'TYPE') say('200 OK');
      else if (cmd === 'PASV') { const s = net.createServer(); const ready = new Promise((r) => { s.on('connection', (x) => { x.on('error', () => {}); s.close(); r(x); }); }); data = { ready }; s.listen(0, '127.0.0.1', () => { const p = s.address().port; say(`227 Entering Passive Mode (10,0,0,1,${p >> 8},${p & 255})`); }); }
      else if (cmd === 'CWD') { if (arg === '/' || files.get(arg) === null) { cwd = arg; say('250 OK'); } else say('550 No such directory'); }
      else if (cmd === 'PWD') say(`257 "${cwd}" is current directory`);
      else if (cmd === 'LIST') { const pre = cwd === '/' ? '/' : `${cwd}/`; const rows = [...files].filter(([p]) => p.startsWith(pre) && !p.slice(pre.length).includes('/')).map(([p, v]) => `${v ? '-' : 'd'}rw-rw-rw- 1 user ftp ${String(v?.length ?? 0).padStart(10)} Jan 01 2026 ${p.slice(pre.length)}\r\n`); say('150 Listing'); withData((s) => { s.end(rows.join('')); say('226 Done'); }); }
      else if (cmd === 'RETR') { const f = files.get(abs(arg)); if (!f) { say('550 No file'); } else { say('150 Sending'); withData((s) => { s.end(f); say('226 Done'); }); } }
      else if (cmd === 'STOR') { say('150 Send'); withData((s) => { const b = []; s.on('data', (x) => b.push(x)); s.on('end', () => { files.set(abs(arg), Buffer.concat(b)); s.end(); say('226 Done'); }); }); }
      else if (cmd === 'MKD') { if (files.has(arg)) say('550 Exists'); else { files.set(arg, null); say(`257 "${arg}" created`); } }
      else if (cmd === 'DELE' || cmd === 'RMD') say(files.delete(arg) ? '250 OK' : '550 No');
      else if (cmd === 'RNFR') { from = arg; say(files.has(arg) ? '350 To?' : '550 No'); }
      else if (cmd === 'RNTO') { files.set(arg, files.get(from)); files.delete(from); say('250 OK'); } else say('502 What?');
    } });
  });

  // Picture: a border, 16 colour bars, and a white block that moves every frame.
  let frame = 0; let seq = 0;
  const picture = (n) => { const px = Buffer.alloc(192 * 272, 0xee); for (let y = 36; y < 236; y++) for (let x = 16; x < 176; x++) { const c = Math.floor((x - 16) / 10); px[y * 192 + x] = y < 140 ? c | (c << 4) : 0x66; } const bx = 20 + (n % 140); for (let y = 170; y < 200; y++) px.fill(0x11, y * 192 + bx, y * 192 + bx + 15); return px; };
  const start = Date.now();
  timers.push(setInterval(() => { while (frame < (Date.now() - start) / 20) { const px = picture(frame); if (streams.video) for (let l = 0; l < 272; l += 4) { const p = Buffer.alloc(780); p.writeUInt16LE(seq++ & 65535, 0); p.writeUInt16LE(frame & 65535, 2); p.writeUInt16LE(l | (l === 268 ? 0x8000 : 0), 4); p.writeUInt16LE(384, 6); p[8] = 4; p[9] = 4; px.copy(p, 12, l * 192, (l + 4) * 192); udp.send(p, streams.video.port, streams.video.ip); } frame++; } }, 5));
  let sent = 0; let phase = 0;
  timers.push(setInterval(() => { while (sent < (Date.now() - start) / 1000 * 47983 / 192) { const p = Buffer.alloc(770); p.writeUInt16LE(sent & 65535, 0); for (let i = 0; i < 192; i++) { phase += 440 * 2 * Math.PI / 47983; const v = Math.round(Math.sin(phase) * 8000); p.writeInt16LE(v, 2 + i * 4); p.writeInt16LE(v, 4 + i * 4); } if (streams.audio) udp.send(p, streams.audio.port, streams.audio.ip); sent++; } }, 5));

  return new Promise((resolve) => { server.listen(httpPort, '127.0.0.1', () => ftp.listen(ftpPort, '127.0.0.1', () => resolve({
    log, memory, files, drives, configs, streams, httpPort: server.address().port, ftpPort: ftp.address().port,
    close() { timers.forEach(clearInterval); server.closeAllConnections(); server.close(); ftp.close(); udp.close(); },
  }))); });
}
if (process.argv[1]?.endsWith('mock-device.mjs')) { const m = await startMock({ password: process.env.MOCK_PASSWORD }); console.log(`Mock device: HTTP ${m.httpPort}, FTP ${m.ftpPort}`); }
