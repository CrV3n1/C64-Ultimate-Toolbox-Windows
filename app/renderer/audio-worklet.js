// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

// Ring buffer for the C64's audio. The C64 runs at 47.98 kHz (PAL) or 47.94 kHz (NTSC) and not at
// exactly 48, so the playback speed follows how full the buffer is: no clicks and no growing delay.

const SIZE = 48000;
const TARGET = 2880; // 60 ms

class C64Audio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.left = new Float32Array(SIZE); this.right = new Float32Array(SIZE);
    this.write = 0; this.read = 0; this.playing = false; this.level = TARGET; this.underruns = 0;
    this.port.onmessage = ({ data }) => {
      if (data === 'reset') { this.write = 0; this.read = 0; this.playing = false; return; }
      if (data === 'stats') { this.port.postMessage({ level: this.write - this.read, underruns: this.underruns }); return; }
      for (let i = 0; i + 1 < data.length; i += 2) {
        const w = this.write++ % SIZE;
        this.left[w] = data[i] / 32768; this.right[w] = data[i + 1] / 32768;
      }
    };
  }

  process(_, [[left, right]]) {
    let fill = this.write - this.read;
    if (!this.playing && fill >= TARGET) { this.playing = true; this.level = fill; }
    if (!this.playing) return true;
    if (fill > TARGET * 4) { this.read = this.write - TARGET; fill = TARGET; this.level = TARGET; } // after a stall, catch up
    this.level += (fill - this.level) * 0.005;
    const speed = 1 + Math.max(-0.01, Math.min(0.01, (this.level - TARGET) / TARGET * 0.02));
    for (let i = 0; i < left.length; i++) {
      const at = Math.floor(this.read);
      if (at + 1 >= this.write) { this.playing = false; this.underruns++; break; }
      const f = this.read - at; const a = at % SIZE; const b = (at + 1) % SIZE;
      left[i] = this.left[a] * (1 - f) + this.left[b] * f;
      if (right) right[i] = this.right[a] * (1 - f) + this.right[b] * f;
      this.read += speed;
    }
    return true;
  }
}
registerProcessor('c64-audio', C64Audio);
