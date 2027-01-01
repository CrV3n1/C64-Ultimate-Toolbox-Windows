import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import dgram from 'node:dgram';
import { createRequire } from 'node:module';
import { tokenize, highlight } from '../renderer/basic.js';
import { SAMPLES } from '../renderer/samples.js';
import { disassemble } from '../renderer/disasm.js';
import { Keyboard, Joystick, Mouse, inputsFor, petsciiFor } from '../renderer/input.js';
import { startMock } from './mock-device.mjs';

const require = createRequire(import.meta.url);
const { ApiClient } = require('../main/api.js');
const { FtpClient, parseList } = require('../main/ftp.js');
const { StreamReceiver, FrameAssembler } = require('../main/streams.js');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('tokenizer matches the bytes a C64 stores', () => {
  // 10 PRINT "HI" / 20 GOTO 10
  const { data, end } = tokenize('20 goto 10\n10 PRINT "hi"');
  assert.deepEqual([...data], [0x0c, 0x08, 10, 0, 0x99, 0x20, 0x22, 0x48, 0x49, 0x22, 0, 0x15, 0x08, 20, 0, 0x89, 0x20, 0x31, 0x30, 0, 0, 0]);
  assert.equal(end, 0x0801 + data.length);
});
test('tokenizer leaves strings, REM and DATA alone', () => {
  const body = (s) => [...tokenize(s).data].slice(4, -3);
  assert.deepEqual(body('1 rem for'), [143, 32, 0x46, 0x4f, 0x52]);
  assert.deepEqual(body('1 data to:end'), [131, 32, 0x54, 0x4f, 58, 128]);
  assert.deepEqual(body('1 ?"{clr}to"'), [153, 34, 0x93, 0x54, 0x4f, 34]);
  assert.throws(() => tokenize('print'), /line number/); assert.throws(() => tokenize('1 print "{zzz}"'), /escape/); assert.throws(() => tokenize('1 print "š"'), /no character/); assert.throws(() => tokenize(' \n'), /no BASIC/);
});
test('all samples tokenize and highlighting keeps the text', () => {
  assert.equal(SAMPLES.length, 8);
  for (const s of SAMPLES) { assert.ok(tokenize(s.code).data.length > 20, s.name); assert.equal(highlight(s.code).map((p) => p.text).join(''), s.code); }
  assert.ok(SAMPLES[4].code.includes('{grn}\\"'));
});
test('disassembler', () => {
  const out = disassemble(Uint8Array.of(0xa9, 0x01, 0x8d, 0x20, 0xd0, 0xd0, 0xfb, 0x6c, 0xfc, 0xff, 0x0a, 0x02, 0x4c, 0x00), 0xc000).split('\n');
  assert.deepEqual(out.map((l) => l.slice(17)), ['LDA #$01', 'STA $D020', 'BNE $C002', 'JMP ($FFFC)', 'ASL A', '???', '???']);
});
test('key mapping', () => {
  assert.deepEqual(inputsFor({ key: 'A', shiftKey: true }), ['left_shift', 'a']); assert.deepEqual(inputsFor({ key: '"', shiftKey: true }), ['left_shift', '2']);
  assert.deepEqual(inputsFor({ key: 'Home', shiftKey: true }), ['left_shift', 'clr_home']); assert.equal(inputsFor({ key: 'š' }), null); assert.equal(inputsFor({ key: 'constructor' }), null);
  assert.equal(petsciiFor(['a']), 0x41); assert.equal(petsciiFor(['left_shift', '2']), 0x22); assert.equal(petsciiFor(['run_stop', 'restore']), null);
});
const recorder = (fail) => { const sent = []; const api = async (m, ...a) => { sent.push([m, ...a]); await sleep(1); if (fail) { const r = fail(m, ...a); if (r !== undefined) return r; } return 0; }; return { sent, api }; };
test('keyboard: chords share keys and restore is tapped', async () => {
  const { sent, api } = recorder(); const k = new Keyboard(api, assert.fail); k.enable(true);
  k.press(['left_shift', 'a'], 'KeyA'); k.press(['left_shift', 'b'], 'KeyB'); k.release('KeyA'); k.release('KeyB'); k.press(['restore'], 'PageUp'); k.release('PageUp'); await k.pump();
  assert.deepEqual(sent.map(([, [e]]) => `${e.transition} ${e.inputs}`), ['press left_shift,a', 'press b', 'release a', 'release b,left_shift', 'tap restore']);
});
test('keyboard: old firmware falls back to the KERNAL buffer', async () => {
  const mem = { 0xc6: 0 };
  const { api } = recorder((m, a, b) => { if (m === 'input') throw Object.assign(new Error('x'), { code: 'INPUT_UNAVAILABLE' }); if (m === 'readMem') return Uint8Array.of(mem[a]); mem[a] = b; return null; });
  const k = new Keyboard(api, assert.fail); k.enable(true); k.press(['h'], 'KeyH'); k.release('KeyH'); k.press(['i'], 'KeyI'); await k.pump();
  assert.deepEqual([mem[0x277], mem[0x278], mem[0xc6], k.kernal], [0x48, 0x49, 2, true]);
});
test('keyboard: a failure reports once and releases everything next time', async () => {
  let broken = true; const errors = []; const { sent, api } = recorder(() => { if (broken) throw new Error('net'); });
  const k = new Keyboard(api, (e) => errors.push(e)); k.enable(true); k.press(['a'], 'KeyA'); await k.pump(); assert.equal(errors.length, 1); assert.equal(k.enabled, false);
  broken = false; k.enable(true); await k.pump(); assert.equal(sent.at(-1)[1][0].kind, 'release_all');
});
test('joystick sends only differences, on the chosen port', async () => {
  const { sent, api } = recorder(); const j = new Joystick(api, assert.fail); j.set({ enabled: true });
  j.key('ArrowUp', true); j.key('Space', true); await j.sync(); j.key('ArrowUp', false); await j.sync(); j.set({ port: 1 }); await j.sync(); j.set({ active: false }); await j.sync(); await j.sync();
  const ev = sent.flatMap(([, e]) => e).map((e) => `${e.port} ${e.transition} ${e.inputs}`);
  assert.ok(ev.includes('2 release up')); assert.deepEqual(ev.slice(-3), ['1 press fire', '2 release fire', '1 release fire']);
});
test('mouse splits long moves and detaches', async () => {
  const { sent, api } = recorder(); let detached = false; const m = new Mouse(api, assert.fail, () => { detached = true; }); await m.enable(true);
  m.move(300, -5); m.button('left', true); await m.sync(); const moves = sent.flatMap(([, e]) => e).filter((e) => e.move);
  assert.equal(moves.reduce((s, e) => s + (e.move.x ?? 0), 0), 300); assert.ok(moves.every((e) => Math.abs(e.move.x ?? 0) <= 127));
  await m.enable(false); assert.equal(sent.at(-1)[1][0].kind, 'release_all'); assert.ok(detached);
});
test('frame assembler: PAL, NTSC, lost and late packets', () => {
  const out = []; const a = new FrameAssembler((d, h) => out.push([d, h]));
  const pkt = (f, l, last, v) => { const p = Buffer.alloc(780, v); p.writeUInt16LE(0, 0); p.writeUInt16LE(f, 2); p.writeUInt16LE(l | (last ? 0x8000 : 0), 4); return p; };
  for (let l = 0; l < 272; l += 4) a.push(pkt(1, l, l === 268, 0x11)); assert.equal(out[0][1], 272); assert.equal(out[0][0].length, 192 * 272);
  a.push(pkt(1, 0, false, 0x99)); // late
  for (let l = 0; l < 268; l += 4) if (l !== 8) a.push(pkt(2, l, false, 0x22));
  a.push(pkt(3, 0, false, 0x33)); // frame 2 never got its last packet
  assert.equal(out.length, 2); assert.equal(out[1][1], 272); assert.equal(out[1][0][8 * 192], 0x11); assert.equal(out[1][0][0], 0x22);
  for (let l = 0; l < 240; l += 4) a.push(pkt(4, l, l === 236, 0x44)); assert.equal(out.at(-1)[1], 240);
});
test('LIST parsing keeps spaces in names', () => {
  const l = parseList('-rw-rw-rw- 1 user ftp 12 Jan 01 2026 b  two.prg\r\ndrwxr-xr-x 2 u g 0 Jan 01 12:00 Zed\r\n', '/USB');
  assert.deepEqual(l.map((e) => [e.path, e.size, e.isDirectory]), [['/USB/Zed', 0, true], ['/USB/b  two.prg', 12, false]]);
});

test('against the mock device', async (t) => {
  const mock = await startMock({ httpPort: 0, ftpPort: 0, password: 'Secret' }); const api = new ApiClient('127.0.0.1', 'Secret', mock.httpPort); const ftp = new FtpClient('127.0.0.1', 'Secret', mock.ftpPort);
  t.after(() => { api.close(); ftp.close(); mock.close(); });
  await t.test('wrong password is a 403', async () => { const bad = new ApiClient('127.0.0.1', 'x', mock.httpPort); await assert.rejects(bad.info(), (e) => e.status === 403); bad.close(); });
  await t.test('REST', async () => {
    assert.equal((await api.info()).product, 'C64 Ultimate'); await api.mount('a', '/USB2/Cubic Dream.d64'); assert.equal((await api.drives()).a.image_file, '/USB2/Cubic Dream.d64');
    assert.ok(mock.log.at(-2).url.includes('image=%2FUSB2%2FCubic%20Dream.d64'));
    await api.writeMem(0xc000, Uint8Array.of(1, 2, 3)); await api.writeByte(0xc001, 255); assert.deepEqual([...await api.readMem(0xc000, 3)], [1, 255, 3]);
    await api.setConfig('Audio Mixer', 'Vol UltiSid 1', '+6 dB'); assert.equal((await api.configItem('Audio Mixer', 'Vol UltiSid 1')).current, '+6 dB'); await api.createImage('d64', '/USB2/new.d64', 35); assert.ok(mock.files.has('/USB2/new.d64'));
    await sleep(400); await api.info(); // the server has closed the idle connection by now
  });
  await t.test('FTP', async () => {
    assert.deepEqual((await ftp.list('/')).map((e) => e.name), ['SD', 'USB2']); await assert.rejects(ftp.list('/nope')); assert.equal((await ftp.list('/USB2'))[0].name, 'DEMOS'); // works after an error
    assert.equal((await ftp.download('/USB2/Cubic Dream.d64')).length, 174848);
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'c64-')); await fs.mkdir(path.join(dir, 'up', 'sub'), { recursive: true }); await fs.writeFile(path.join(dir, 'up', 'sub', 'x.prg'), Buffer.alloc(300000, 7)); await fs.writeFile(path.join(dir, 'up', 'empty'), '');
    const seen = []; await ftp.upload([path.join(dir, 'up')], '/SD', (p) => seen.push(p)); await fs.rm(dir, { recursive: true });
    assert.equal(mock.files.get('/SD/up/sub/x.prg').length, 300000); assert.equal(mock.files.get('/SD/up/empty').length, 0); assert.equal(seen.at(-1).done, 4);
    await ftp.rename('/SD/up/empty', '/SD/e'); await ftp.remove('/SD/e'); assert.ok(!mock.files.has('/SD/e')); await assert.rejects(ftp.mkdir('/a\r\nDELE /b'));
    ftp.close(); assert.ok((await ftp.list('/SD')).length); // reconnects
  });
  await t.test('streams, moving past a port in use', async () => {
    const blocker = dgram.createSocket('udp4'); await new Promise((r) => { blocker.bind(21000, '0.0.0.0', r); });
    let frames = 0; let bytes = 0; const rx = new StreamReceiver({ onFrame: (d, h) => { frames++; assert.equal(h, 272); }, onAudio: (d) => { bytes += d.length; } });
    await assert.rejects(rx.start(21000, 21001), /already used/); const p = await rx.start(21000, 21001, { search: true }); assert.equal(p.videoPort, 21002);
    await api.startStream('video', '127.0.0.1', p.videoPort); await api.startStream('audio', '127.0.0.1', p.audioPort); await sleep(1000); rx.stop(); blocker.close();
    assert.ok(frames > 40 && frames < 60, `${frames} frames`); assert.ok(bytes > 150000, `${bytes} audio bytes`);
  });
});
test('commands are typed through the KERNAL on old firmware', async () => {
  const mock = await startMock({ httpPort: 0, ftpPort: 0, oldFirmware: true }); const api = new ApiClient('127.0.0.1', '', mock.httpPort);
  await api.typeCommand('load'); assert.equal(Buffer.from(mock.memory.subarray(0x277, 0x277 + mock.memory[0xc6])).toString(), 'LOAD"*",8\r'); api.close(); mock.close();
});
