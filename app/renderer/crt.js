// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

// CRT post-processing, translated from the original Metal shader to WebGL 2.

const PALETTE = ['000000', 'F7F7F7', '8D2F34', '6AD4CD', '9835A4', '4CB442', '2C29B1', 'EFEF5D', '984E20', '5B3800', 'D1676D', '4A4A4A', '7B7B7B', '9FEF93', '6D6AEF', 'B2B2B2']
  .map((c) => { const n = parseInt(c, 16); return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)) >>> 0; });

const WIDTH = 384;

const VERTEX = `#version 300 es
out vec2 vUV;
void main() {
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUV = vec2(p.x, p.y);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// uv has its origin at the top left, like the picture; the accumulation textures at the bottom left.
const CRT = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 frag;
uniform sampler2D src, prev;
uniform vec2 srcSize;
uniform float outHeight;
uniform float scanlineIntensity, scanlineWidth, blurRadius, bloomIntensity, bloomRadius;
uniform float afterglowStrength, afterglowDecaySpeed, tintStrength, maskIntensity, curvatureAmount, vignetteStrength, dt;
uniform int tintMode, maskType;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec3 tap(vec2 uv) { return texture(src, uv).rgb; }

vec3 blurred(vec2 uv) {
  vec2 o = blurRadius * 2.0 / srcSize;
  vec3 c = tap(uv) * 0.25;
  c += (tap(uv + vec2(o.x, 0)) + tap(uv - vec2(o.x, 0)) + tap(uv + vec2(0, o.y)) + tap(uv - vec2(0, o.y))) * 0.125;
  c += (tap(uv + o) + tap(uv - o) + tap(uv + vec2(-o.x, o.y)) + tap(uv + vec2(o.x, -o.y))) * 0.0625;
  return c;
}

vec3 bloom(vec2 uv, vec3 base) {
  vec2 n = bloomRadius * 3.0 / srcSize, f = n * 2.0, d = n * 0.707;
  vec3 b = base * 0.16;
  b += (tap(uv + vec2(n.x, 0)) + tap(uv - vec2(n.x, 0)) + tap(uv + vec2(0, n.y)) + tap(uv - vec2(0, n.y))) * 0.10;
  b += (tap(uv + d) + tap(uv - d) + tap(uv + vec2(-d.x, d.y)) + tap(uv + vec2(d.x, -d.y))) * 0.06;
  b += (tap(uv + vec2(f.x, 0)) + tap(uv - vec2(f.x, 0)) + tap(uv + vec2(0, f.y)) + tap(uv - vec2(0, f.y))) * 0.05;
  vec3 r = base + b * smoothstep(0.1, 0.8, dot(base, LUMA)) * bloomIntensity;
  vec3 over = max(r - 0.8, 0.0);
  return min(r, vec3(0.8)) + over / (1.0 + over * 2.5);
}

vec3 mask(ivec2 p) {
  float dim = 1.0 - maskIntensity * 0.4;
  int col = p.x % 3;
  if (maskType == 2) col = (p.x + (p.y % 2) * 2) % 3;
  if (maskType == 3) {
    if (p.y % 3 == 2) return vec3(dim);
    col = (p.x + (p.y / 3 % 2) * 2) % 3;
  }
  return col == 0 ? vec3(1, dim, dim) : col == 1 ? vec3(dim, 1, dim) : vec3(dim, dim, 1);
}

void main() {
  vec2 straight = vec2(vUV.x, 1.0 - vUV.y), uv = straight;
  frag = vec4(0, 0, 0, 1);
  if (curvatureAmount > 0.0) {
    vec2 c = uv * 2.0 - 1.0;
    uv = c * (1.0 + curvatureAmount * 0.2 * dot(c, c)) * 0.5 + 0.5;
    if (any(lessThan(uv, vec2(0))) || any(greaterThan(uv, vec2(1)))) return;
  }
  vec3 color = blurRadius > 0.0 ? blurred(uv) : tap((floor(uv * srcSize) + 0.5) / srcSize);
  if (bloomIntensity > 0.0) color = bloom(uv, color);
  if (scanlineIntensity > 0.0) {
    float s = pow(max(sin(fract(straight.y * srcSize.y) * 3.14159265), 0.0), mix(1.0, 8.0, scanlineWidth));
    color *= mix(mix(1.0, s, scanlineIntensity), 1.0, dot(color, LUMA) * 0.5);
  }
  if (maskType > 0) color *= mask(ivec2(gl_FragCoord.x, outHeight - gl_FragCoord.y));
  if (tintMode > 0) {
    float l = dot(color, LUMA);
    vec3 t = tintMode == 1 ? vec3(l, l * 0.75, l * 0.3) : tintMode == 2 ? vec3(l * 0.3, l * 0.95, l * 0.25) : vec3(l);
    color = mix(color, t, tintStrength);
  }
  if (vignetteStrength > 0.0) {
    vec2 c = uv * 2.0 - 1.0;
    color *= smoothstep(0.0, 1.0, 1.0 - dot(c, c) * vignetteStrength * 0.35);
  }
  if (afterglowStrength > 0.0) {
    // P22 phosphor: red glows longest, blue fades fastest. The strength applies per 1/60 s, so the
    // glow looks the same on any monitor.
    vec3 decay = exp(-vec3(0.8, 1.0, 1.5) * afterglowDecaySpeed * dt);
    color = max(color, texture(prev, vUV).rgb * decay * pow(afterglowStrength, dt * 60.0));
  }
  frag = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

const COPY = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 frag;
uniform sampler2D tex;
void main() { frag = vec4(texture(tex, vUV).rgb, 1.0); }`;

const FLOATS = ['scanlineIntensity', 'scanlineWidth', 'blurRadius', 'bloomIntensity', 'bloomRadius', 'afterglowStrength', 'afterglowDecaySpeed', 'tintStrength', 'maskIntensity', 'curvatureAmount', 'vignetteStrength'];

export class CrtRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.rgba = new Uint32Array(WIDTH * 272);
    this.height = 272; this.hasFrame = false; this.dirty = true; this.last = 0; this.locked = false;
    this.settings = {};
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => this.init());
    this.init();
  }

  init() {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available. Update the graphics driver.');
    this.gl = gl;
    this.half = !!gl.getExtension('EXT_color_buffer_float'); // smooth fading needs more than 8 bits
    this.crt = this.program(CRT); this.copy = this.program(COPY);
    gl.bindVertexArray(gl.createVertexArray());
    this.frameTex = this.texture(gl.LINEAR);
    this.accum = [0, 1].map(() => ({ tex: this.texture(gl.NEAREST), fbo: gl.createFramebuffer() }));
    this.flip = 0; this.accumSize = ''; this.texHeight = 0; this.newFrame = this.hasFrame; this.dirty = true;
  }

  program(fragment) {
    const { gl } = this; const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(p);
    const at = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) ?? 0;
    for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); at[name] = gl.getUniformLocation(p, name); }
    return { p, at };
  }

  texture(filter) {
    const { gl } = this; const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Takes a frame of 4-bit pixels, low nibble first. */
  setFrame(indexed, height) {
    const out = this.rgba;
    for (let i = 0, j = 0; i < indexed.length; i++) { const b = indexed[i]; out[j++] = PALETTE[b & 15]; out[j++] = PALETTE[b >> 4]; }
    this.height = height; this.newFrame = true; this.hasFrame = true;
  }

  setSettings(s) { this.settings = { ...s }; this.dirty = true; }

  clear() { this.hasFrame = false; this.newFrame = false; this.accumSize = ''; const { gl } = this; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }

  /** Draws when something changed. Returns true when it did. */
  render(now) {
    const { gl, settings: s, canvas } = this;
    if (!this.hasFrame || gl.isContextLost()) return false;
    if (!this.locked) {
      const scale = window.devicePixelRatio || 1;
      // Even sizes only: video encoders need them.
      const w = Math.max(2, Math.round(canvas.clientWidth * scale / 2) * 2); const h = Math.max(2, Math.round(canvas.clientHeight * scale / 2) * 2);
      if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; this.dirty = true; }
    }
    const glow = s.afterglowStrength > 0;
    if (!this.newFrame && !this.dirty && !glow) { this.last = now; return false; }
    const { width, height } = canvas;

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frameTex);
    if (this.newFrame) {
      const px = new Uint8Array(this.rgba.buffer, 0, WIDTH * this.height * 4);
      if (this.texHeight !== this.height) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, WIDTH, this.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); this.texHeight = this.height; } else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WIDTH, this.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
    }
    if (this.accumSize !== `${width}x${height}`) {
      for (const a of this.accum) {
        gl.bindTexture(gl.TEXTURE_2D, a.tex);
        if (this.half) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, a.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a.tex, 0);
      }
      this.accumSize = `${width}x${height}`;
    }

    const read = this.accum[this.flip]; const write = this.accum[1 - this.flip];
    const { p, at } = this.crt;
    gl.viewport(0, 0, width, height);
    gl.useProgram(p);
    gl.bindTexture(gl.TEXTURE_2D, this.frameTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, read.tex);
    gl.uniform1i(at.src, 0); gl.uniform1i(at.prev, 1);
    gl.uniform2f(at.srcSize, WIDTH, this.height);
    gl.uniform1f(at.outHeight, height);
    gl.uniform1f(at.dt, Math.min(0.25, this.last ? (now - this.last) / 1000 : 1 / 60));
    for (const f of FLOATS) gl.uniform1f(at[f], s[f] ?? 0);
    gl.uniform1i(at.tintMode, s.tintMode ?? 0); gl.uniform1i(at.maskType, s.maskType ?? 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.copy.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, write.tex);
    gl.uniform1i(this.copy.at.tex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    this.flip = 1 - this.flip; this.last = now; this.newFrame = false; this.dirty = false;
    return true;
  }

  /** A PNG of the picture as shown, CRT effects included. */
  screenshot() {
    this.dirty = true;
    this.render(performance.now()); // the drawing buffer is only readable right after drawing
    return new Promise((resolve, reject) => {
      this.canvas.toBlob((b) => (b ? resolve(b.arrayBuffer()) : reject(new Error('Could not take the screenshot'))), 'image/png');
    });
  }
}
