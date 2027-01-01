// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

'use strict';
const dgram = require('node:dgram');

const BYTES_PER_LINE = 192; // 384 pixels, 4 bits each
const LINES_PER_PACKET = 4;
const VIDEO_PACKET = 780;
const AUDIO_PACKET = 770;

/** Puts the UDP video packets together into 4-bit indexed frames. */
class FrameAssembler {
  constructor(onFrame) { this.onFrame = onFrame; this.reset(); }

  reset() {
    this.buffer = Buffer.alloc(BYTES_PER_LINE * 272);
    this.frame = -1; this.maxLine = 0; this.got = 0; this.done = false; this.height = 272;
  }

  push(p) {
    if (p.length !== VIDEO_PACKET) return;
    const frame = p.readUInt16LE(2);
    const raw = p.readUInt16LE(4);
    const line = raw & 0x7fff;
    if (frame !== this.frame) {
      if (!this.done && this.got) this.emit(false);
      this.frame = frame; this.maxLine = 0; this.got = 0; this.done = false;
    }
    if (this.done) return; // late packet of a frame already shown
    // The buffer keeps the previous frame, so a lost packet shows slightly old lines and not a gap.
    if (line + LINES_PER_PACKET <= 272) p.copy(this.buffer, line * BYTES_PER_LINE, 12);
    this.maxLine = Math.max(this.maxLine, line);
    this.got++;
    if (raw & 0x8000) this.emit(true);
  }

  emit(complete) {
    this.done = true;
    // Only a complete frame tells PAL (272 lines) from NTSC (240).
    if (complete) this.height = this.maxLine + LINES_PER_PACKET <= 240 ? 240 : 272;
    this.onFrame(new Uint8Array(this.buffer.subarray(0, this.height * BYTES_PER_LINE)), this.height);
  }
}

function bind(port, onMessage) {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    s.once('error', (e) => { s.close(); reject(e); });
    s.bind(port, '0.0.0.0', () => {
      s.removeAllListeners('error');
      s.on('error', () => {});
      try { s.setRecvBufferSize(4 * 1024 * 1024); } catch { /* keep the system default */ }
      s.on('message', onMessage);
      resolve(s);
    });
  });
}

class StreamReceiver {
  constructor({ onFrame, onAudio }) {
    this.assembler = new FrameAssembler(onFrame);
    this.onAudio = onAudio;
    this.sockets = [];
    this.pcm = [];
  }

  /** With `search`, moves on to higher ports while the wanted ones are taken by another program. */
  async start(videoPort, audioPort, { search = false } = {}) {
    for (let i = 0; ; i += 2) {
      let video;
      try {
        video = await bind(videoPort + i, (m) => this.assembler.push(m));
        const audio = await bind(audioPort + i, (m) => this.audio(m));
        this.sockets = [video, audio];
        return { videoPort: videoPort + i, audioPort: audioPort + i };
      } catch (e) {
        video?.close();
        if (!search || i >= 40) {
          const why = e.code === 'EADDRINUSE' ? 'is already used by another program' : `cannot be opened (${e.code})`;
          throw Object.assign(new Error(`UDP port ${e.port ?? videoPort} ${why}.`), { code: e.code });
        }
      }
    }
  }

  audio(m) {
    if (m.length !== AUDIO_PACKET) return;
    this.pcm.push(m.subarray(2));
    if (this.pcm.length >= 3) { // 12 ms per message to the window
      this.onAudio(new Uint8Array(Buffer.concat(this.pcm)));
      this.pcm = [];
    }
  }

  stop() { for (const s of this.sockets) s.close(); this.sockets = []; this.pcm = []; this.assembler.reset(); }
}

module.exports = { StreamReceiver, FrameAssembler };
