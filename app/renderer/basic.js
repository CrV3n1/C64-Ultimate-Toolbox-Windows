// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

/** BASIC V2 keywords and tokens, longest first so that greedy matching works. */
const TOKENS = [
  ['restore', 140], ['input#', 132], ['return', 142], ['verify', 149], ['print#', 152], ['right$', 201],
  ['input', 133], ['gosub', 141], ['print', 153], ['close', 160], ['left$', 200],
  ['next', 130], ['data', 131], ['read', 135], ['goto', 137], ['stop', 144], ['wait', 146], ['load', 147], ['save', 148],
  ['poke', 151], ['cont', 154], ['list', 155], ['open', 159], ['tab(', 163], ['spc(', 166], ['then', 167], ['step', 169],
  ['peek', 194], ['str$', 196], ['chr$', 199], ['mid$', 202],
  ['end', 128], ['for', 129], ['dim', 134], ['let', 136], ['run', 138], ['rem', 143], ['def', 150], ['clr', 156], ['cmd', 157],
  ['sys', 158], ['get', 161], ['new', 162], ['not', 168], ['and', 175], ['sgn', 180], ['int', 181], ['abs', 182], ['usr', 183],
  ['fre', 184], ['pos', 185], ['sqr', 186], ['rnd', 187], ['log', 188], ['exp', 189], ['cos', 190], ['sin', 191], ['tan', 192],
  ['atn', 193], ['len', 195], ['val', 197], ['asc', 198],
  ['if', 139], ['on', 145], ['to', 164], ['fn', 165], ['or', 176], ['go', 203],
  ['+', 170], ['-', 171], ['*', 172], ['/', 173], ['^', 174], ['>', 177], ['=', 178], ['<', 179], ['?', 153],
];

export const SPECIAL = [
  ['{rvs off}', 0x92], ['{rvs on}', 0x12], ['{up}', 0x91], ['{down}', 0x11], ['{left}', 0x9d], ['{rght}', 0x1d], ['{right}', 0x1d],
  ['{clr}', 0x93], ['{clear}', 0x93], ['{home}', 0x13], ['{blk}', 0x90], ['{wht}', 0x05], ['{red}', 0x1c], ['{cyn}', 0x9f],
  ['{pur}', 0x9c], ['{grn}', 0x1e], ['{blu}', 0x1f], ['{yel}', 0x9e], ['{org}', 0x81], ['{brn}', 0x95], ['{lred}', 0x96],
  ['{dgry}', 0x97], ['{mgry}', 0x98], ['{lgrn}', 0x99], ['{lblu}', 0x9a], ['{lgry}', 0x9b],
];

const START = 0x0801;
const REM = 143; const DATA = 131; const QUOTE = 34; const COLON = 58;

function tokenizeLine(line) {
  const m = /^(\d+)\s*(.*)$/.exec(line);
  // 63999 is the highest line number BASIC V2 takes.
  if (!m || Number(m[1]) > 63999) throw new Error(`Invalid or missing line number: ${line}`);
  const bytes = [];
  let rest = m[2];
  let quotes = false; let rem = false; let data = false;
  scan: while (rest) {
    if (!quotes && !rem && !data) {
      for (const [word, token] of TOKENS) {
        if (rest.startsWith(word)) {
          bytes.push(token); rest = rest.slice(word.length);
          if (token === REM) rem = true;
          if (token === DATA) data = true;
          continue scan;
        }
      }
    }
    if (rest[0] === '{') {
      const code = SPECIAL.find(([c]) => rest.startsWith(c));
      if (!code) throw new Error(`Unknown escape code in line ${m[1]}: ${rest.slice(0, 20)}`);
      bytes.push(code[1]); rest = rest.slice(code[0].length);
      continue;
    }
    const byte = petscii(rest[0], m[1]);
    if (byte === QUOTE) quotes = !quotes;
    if (byte === COLON && !quotes) data = false;
    bytes.push(byte); rest = rest.slice(1);
  }
  return { number: Number(m[1]), bytes };
}

function petscii(ch, line) {
  const o = { '£': 0x5c, '↑': 0x5e, '←': 0x5f, 'π': 0xff }[ch] ?? ch.codePointAt(0);
  if (o >= 0x61 && o <= 0x7a) return o - 0x20;
  if (o > 0xff || (o > 0x7e && o !== 0xff) || o < 0x20) throw new Error(`The C64 has no character "${ch}" (line ${line})`);
  return o;
}

/** Turns a program into the bytes for $0801 and the end address for the pointer at $2D. */
export function tokenize(program) {
  const lines = new Map(); // a line entered twice replaces the first, as on the C64
  for (const text of program.split('\n')) {
    const t = text.trim().toLowerCase();
    if (t) { const l = tokenizeLine(t); lines.set(l.number, l); }
  }
  if (!lines.size) throw new Error('There is no BASIC program to run');
  const out = [];
  let addr = START;
  for (const l of [...lines.values()].sort((a, b) => a.number - b.number)) {
    addr += l.bytes.length + 5;
    out.push(addr & 255, addr >> 8, l.number & 255, l.number >> 8, ...l.bytes, 0);
  }
  out.push(0, 0);
  if (START + out.length > 0xa000) throw new Error('The program does not fit in BASIC memory');
  return { data: Uint8Array.from(out), end: START + out.length };
}

/** Splits source text into { text, kind } pieces for colouring. */
export function highlight(source) {
  const words = TOKENS.map(([w]) => w).filter((w) => /[a-z]/.test(w)).map((w) => w.replace(/[$(]/g, '\\$&')).join('|');
  const re = new RegExp(`(^[ \\t]*\\d+)|(rem[^\\n]*)|("[^"\\n]*"?)|(\\{[^}\\n]*\\})|(${words})|(\\d+(?:\\.\\d+)?)`, 'gim');
  const kinds = ['line', 'rem', 'str', 'code', 'kw', 'num'];
  const out = []; let last = 0;
  for (const m of source.matchAll(re)) {
    if (m.index > last) out.push({ text: source.slice(last, m.index) });
    const kind = kinds[m.slice(1).findIndex((g) => g !== undefined)];
    if (kind === 'str') for (const p of m[0].split(/(\{[^}\n]*\})/)) { if (p) out.push({ text: p, kind: p[0] === '{' ? 'code' : 'str' }); } else out.push({ text: m[0], kind });
    last = m.index + m[0].length;
  }
  if (last < source.length) out.push({ text: source.slice(last) });
  return out;
}
