// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

// Keyboard, joystick and mouse forwarding. `api(method, ...args)` calls the REST client.

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const unavailable = (e) => e.code === 'INPUT_UNAVAILABLE';
const minus = (a, b) => [...a].filter((x) => !b.has(x));
const S = 'left_shift';

export const SPECIAL_KEYS = [
  [['F1', ['f1']], ['F2', [S, 'f1']], ['F3', ['f3']], ['F4', [S, 'f3']], ['F5', ['f5']], ['F6', [S, 'f5']], ['F7', ['f7']], ['F8', [S, 'f7']]],
  [['RUN/STOP', ['run_stop']], ['STOP+RESTORE', ['run_stop', 'restore']], ['HOME', ['clr_home']], ['CLR', [S, 'clr_home']],
    ['INST', [S, 'inst_del']], ['DEL', ['inst_del']], ['▲', [S, 'cursor_up_down']], ['▼', ['cursor_up_down']],
    ['◀', [S, 'cursor_left_right']], ['▶', ['cursor_left_right']], ['£', ['pound']], ['↑', ['arrow_up']], ['←', ['arrow_left']], ['SH+RET', [S, 'return']]],
];

const SYMBOLS = {
  ' ': 'space', '+': 'plus', '-': 'minus', '.': 'period', ':': 'colon', '@': 'at', ',': 'comma', '£': 'pound', '*': 'star',
  ';': 'semicolon', '=': 'equals', '↑': 'arrow_up', '^': 'arrow_up', '←': 'arrow_left', _: 'arrow_left', '/': 'slash',
};
const SHIFTED = {
  '!': '1', '"': '2', '#': '3', $: '4', '%': '5', '&': '6', "'": '7', '(': '8', ')': '9', '[': 'colon', ']': 'semicolon', '<': 'comma', '>': 'period', '?': 'slash',
};
const NAMED = {
  Backspace: [['inst_del'], [S, 'inst_del']], Delete: [['inst_del'], [S, 'inst_del']], Insert: [[S, 'inst_del']], Enter: [['return'], [S, 'return']],
  Home: [['clr_home'], [S, 'clr_home']], Escape: [['run_stop'], [S, 'run_stop']], PageUp: [['restore']],
  ArrowUp: [[S, 'cursor_up_down']], ArrowDown: [['cursor_up_down']], ArrowLeft: [[S, 'cursor_left_right']], ArrowRight: [['cursor_left_right']],
  F1: [['f1']], F2: [[S, 'f1']], F3: [['f3']], F4: [[S, 'f3']], F5: [['f5']], F6: [[S, 'f5']], F7: [['f7']], F8: [[S, 'f7']],
};

/** Runs `drain` once at a time. A request made while it runs, even at its very end, runs it again. */
class Sender {
  sync() { this.again = true; this.running ??= this.loop(); return this.running; }

  async loop() {
    try { while (this.again) { this.again = false; await this.drain(); } } finally { this.running = null; }
  }
}

/** The C64 keys for a KeyboardEvent, or null when it has none. */
export function inputsFor({ key, shiftKey }) {
  if (Object.hasOwn(NAMED, key)) return NAMED[key][shiftKey ? 1 : 0] ?? NAMED[key][0];
  if (/^[a-z0-9]$/.test(key)) return [key];
  if (/^[A-Z]$/.test(key)) return [S, key.toLowerCase()];
  if (Object.hasOwn(SYMBOLS, key)) return [SYMBOLS[key]];
  if (Object.hasOwn(SHIFTED, key)) return [S, SHIFTED[key]];
  return null;
}

const PLAIN = {
  space: 0x20, plus: 0x2b, minus: 0x2d, period: 0x2e, colon: 0x3a, at: 0x40, comma: 0x2c, pound: 0x5c, star: 0x2a, semicolon: 0x3b,
  equals: 0x3d, arrow_up: 0x5e, arrow_left: 0x5f, slash: 0x2f, return: 0x0d, run_stop: 0x03, clr_home: 0x13, inst_del: 0x14,
  f1: 0x85, f3: 0x86, f5: 0x87, f7: 0x88, cursor_up_down: 0x11, cursor_left_right: 0x1d,
};
const WITH_SHIFT = {
  space: 0x20, colon: 0x5b, semicolon: 0x5d, comma: 0x3c, period: 0x3e, slash: 0x3f, return: 0x8d, clr_home: 0x93, inst_del: 0x94,
  f1: 0x89, f3: 0x8a, f5: 0x8b, f7: 0x8c, cursor_up_down: 0x91, cursor_left_right: 0x9d,
};
export function petsciiFor(inputs) {
  const shifted = inputs.includes(S);
  const keys = inputs.filter((k) => k !== S);
  if (keys.length !== 1) return null;
  const [k] = keys;
  if (/^[a-z]$/.test(k)) return k.charCodeAt(0) - 97 + (shifted ? 0xc1 : 0x41);
  if (/^[1-9]$/.test(k)) return k.charCodeAt(0) - (shifted ? 0x10 : 0);
  if (k === '0') return 0x30;
  return (shifted ? WITH_SHIFT : PLAIN)[k] ?? null;
}

/**
 * Firmware with the input API (C64U 1.2+) gets real key presses and releases. Older firmware
 * gets PETSCII in the KERNAL keyboard buffer, which works in BASIC but not in most games.
 */
export class Keyboard extends Sender {
  constructor(api, onError) { super(); this.api = api; this.onError = onError; this.enabled = false; this.kernal = false; this.held = new Map(); this.queue = []; this.recover = false; }

  enable(on) {
    this.enabled = on;
    if (!on) this.releaseAll(); else if (this.recover) this.pump();
  }

  active() { return new Set([...this.held.values()].flat()); }

  press(inputs, code, repeat = false) {
    if (!this.enabled) return;
    if (repeat || this.held.has(code)) {
      // The C64 repeats held keys itself; in the KERNAL buffer nothing is held, so Windows repeats.
      if (repeat && this.kernal) this.add(inputs, [], 'tap');
      return;
    }
    // RESTORE is not in the key matrix: the firmware only takes it as a tap.
    if (inputs.includes('restore')) { this.held.set(code, []); this.add(inputs, inputs, 'tap'); return; }
    const active = this.active();
    this.held.set(code, inputs);
    this.add(inputs, inputs.filter((k) => !active.has(k)), 'press');
  }

  release(code) {
    const inputs = this.held.get(code);
    if (!inputs) return false;
    this.held.delete(code);
    const active = this.active();
    this.add(inputs, [...inputs].reverse().filter((k) => !active.has(k)), 'release');
    return true;
  }

  releaseAll() { for (const code of [...this.held.keys()]) this.release(code); }

  tap(inputs) {
    if (!this.enabled) return;
    const active = this.active();
    this.add(inputs, inputs.filter((k) => !active.has(k)), 'tap');
  }

  add(chord, changed, transition) { if (chord.length) { this.queue.push({ chord, changed, transition }); this.pump(); } }

  /** Runs until everything queued is sent; the returned promise never rejects. */
  pump() { return this.sync(); }

  async drain() {
    try {
      if (this.recover && this.enabled) {
        await this.api('input', [{ kind: 'release_all' }]).catch((e) => { if (unavailable(e)) this.kernal = true; else throw e; });
        this.recover = false;
      }
      while (this.queue.length) {
        const ev = this.queue.shift();
        if (!this.kernal) {
          if (!ev.changed.length) continue;
          try {
            await this.api('input', [{ kind: 'keyboard', inputs: ev.changed, transition: ev.transition }]);
            continue;
          } catch (e) { if (!unavailable(e)) throw e; this.kernal = true; }
        }
        const code = ev.transition === 'release' ? null : petsciiFor(ev.chord);
        if (code != null) await this.buffer(code);
      }
    } catch (e) {
      // Keys may still be down on the C64; let go of them the next time.
      this.recover = !this.kernal;
      this.held.clear(); this.queue = []; this.enabled = false;
      this.onError(e);
    }
  }

  async buffer(code) {
    for (let i = 0; i < 40; i++) { // wait up to two seconds for room, then drop the key
      const [count] = await this.api('readMem', 0xc6, 1);
      if (count < 10) {
        await this.api('writeByte', 0x0277 + count, code);
        await this.api('writeByte', 0xc6, count + 1);
        return;
      }
      await sleep(50);
    }
  }
}

const JOY_KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Space: 'fire' };

export function padInputs(pad) {
  const b = (i) => pad.buttons[i]?.pressed; const [x = 0, y = 0] = pad.axes; const s = new Set();
  if (b(12) || y < -0.5) s.add('up');
  if (b(13) || y > 0.5) s.add('down');
  if (b(14) || x < -0.5) s.add('left');
  if (b(15) || x > 0.5) s.add('right');
  if (b(0) || b(2)) s.add('fire');
  if (b(1)) s.add('fire2');
  if (b(3)) s.add('fire3');
  return s;
}

/** Arrow keys + Space and the first controller drive `port`; a second controller drives the other one. */
export class Joystick extends Sender {
  constructor(api, onError) { super();
    this.api = api; this.onError = onError; this.enabled = false; this.port = 2; this.useKeys = true;
    this.active = true; this.keys = new Set(); this.pads = []; this.sent = { 1: new Set(), 2: new Set() };
  }

  set(changes) {
    Object.assign(this, changes);
    if (!this.enabled || !this.active || !this.useKeys) this.keys.clear();
    this.sync();
  }

  key(code, down) {
    const input = JOY_KEYS[code];
    if (!this.enabled || !this.useKeys || !input) return false;
    if (down) this.keys.add(input); else this.keys.delete(input);
    this.sync();
    return true;
  }

  poll(gamepads) {
    if (!this.enabled || !this.active) return;
    this.pads = gamepads.slice(0, 2).map(padInputs);
    this.sync();
  }

  resend() { this.sent = { 1: new Set(), 2: new Set() }; this.sync(); }

  wanted() {
    const w = { 1: new Set(), 2: new Set() };
    if (this.enabled && this.active) {
      w[this.port] = new Set([...this.keys, ...(this.pads[0] ?? [])]);
      if (this.pads[1]) w[3 - this.port] = new Set(this.pads[1]);
    }
    return w;
  }

  changes(target) {
    const out = [];
    for (const port of [1, 2]) {
      const up = minus(this.sent[port], target[port]); const down = minus(target[port], this.sent[port]);
      if (up.length) out.push({ kind: 'joystick', port, inputs: up, transition: 'release' });
      if (down.length) out.push({ kind: 'joystick', port, inputs: down, transition: 'press' });
    }
    return out;
  }

  /** Sends what differs from the last state; changes made meanwhile go into the next request. */
  async drain() {
    try {
      for (;;) {
        const target = this.wanted();
        const events = this.changes(target);
        if (!events.length) return;
        await this.api('input', events);
        this.sent = target;
      }
    } catch (e) {
      this.enabled = false; this.keys.clear(); this.pads = [];
      this.sent = { 1: new Set(), 2: new Set() };
      if (!unavailable(e)) await this.api('input', [{ kind: 'release_all' }]).catch(() => {});
      this.onError(e);
    }
  }
}

const clamp = (v, m) => Math.trunc(Math.max(-m, Math.min(m, v)));

/** A Commodore 1351 in port 1. The device paces mouse reports, so motion is collected between requests. */
export class Mouse extends Sender {
  constructor(api, onError, onDetach) { super(); this.api = api; this.onError = onError; this.onDetach = onDetach; this.enabled = false; this.used = false; this.clear(); }

  clear() { this.x = 0; this.y = 0; this.wheel = 0; this.buttons = new Set(); this.sent = new Set(); }

  async enable(on) {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) return;
    await this.running;
    this.clear();
    if (this.used) {
      this.used = false;
      // Only `release_all` unplugs the mouse. It also drops keys and joystick, which are then sent again.
      await this.api('input', [{ kind: 'release_all' }]).catch(() => {});
      this.onDetach?.();
    }
  }

  move(dx, dy) { if (this.enabled) { this.x += dx; this.y += dy; this.sync(); } }
  button(name, down) { if (this.enabled) { if (down) this.buttons.add(name); else this.buttons.delete(name); this.sync(); } }
  scroll(d) { if (this.enabled) { this.wheel += d; this.sync(); } }
  releaseButtons() { if (this.buttons.size) { this.buttons.clear(); this.sync(); } }

  async drain() {
    try {
      while (this.enabled) {
        const x = clamp(this.x, 127); const y = clamp(this.y, 127); const vertical = clamp(this.wheel, 64);
        const target = new Set(this.buttons);
        const up = minus(this.sent, target); const down = minus(target, this.sent);
        const events = [];
        if (x || y) events.push({ kind: 'mouse', move: { ...(x && { x }), ...(y && { y }) } });
        if (vertical) events.push({ kind: 'mouse', wheel: { vertical } });
        if (up.length) events.push({ kind: 'mouse', inputs: up, transition: 'release' });
        if (down.length) events.push({ kind: 'mouse', inputs: down, transition: 'press' });
        if (!events.length) return;
        this.x -= x; this.y -= y; this.wheel -= vertical;
        try {
          const queued = await this.api('input', events);
          this.sent = target; this.used = true;
          if (queued > 6) await sleep(20 * (queued - 6));
        } catch (e) {
          if (e.code !== 'HTTP_429') throw e;
          await sleep(200); // the device's report queue is full: drop this motion
        }
      }
    } catch (e) { this.enabled = false; this.clear(); this.onError(e); }
  }
}
