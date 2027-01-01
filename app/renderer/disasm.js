// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Windows port of C64 Ultimate Toolbox by amiantos.

/** Opcode table: mnemonic and addressing mode, null for undocumented opcodes. */
const OPS = [
  'BRK imp', 'ORA izx', null, null, null, 'ORA zp', 'ASL zp', null,
  'PHP imp', 'ORA imm', 'ASL acc', null, null, 'ORA abs', 'ASL abs', null,
  'BPL rel', 'ORA izy', null, null, null, 'ORA zpx', 'ASL zpx', null,
  'CLC imp', 'ORA aby', null, null, null, 'ORA abx', 'ASL abx', null,
  'JSR abs', 'AND izx', null, null, 'BIT zp', 'AND zp', 'ROL zp', null,
  'PLP imp', 'AND imm', 'ROL acc', null, 'BIT abs', 'AND abs', 'ROL abs', null,
  'BMI rel', 'AND izy', null, null, null, 'AND zpx', 'ROL zpx', null,
  'SEC imp', 'AND aby', null, null, null, 'AND abx', 'ROL abx', null,
  'RTI imp', 'EOR izx', null, null, null, 'EOR zp', 'LSR zp', null,
  'PHA imp', 'EOR imm', 'LSR acc', null, 'JMP abs', 'EOR abs', 'LSR abs', null,
  'BVC rel', 'EOR izy', null, null, null, 'EOR zpx', 'LSR zpx', null,
  'CLI imp', 'EOR aby', null, null, null, 'EOR abx', 'LSR abx', null,
  'RTS imp', 'ADC izx', null, null, null, 'ADC zp', 'ROR zp', null,
  'PLA imp', 'ADC imm', 'ROR acc', null, 'JMP ind', 'ADC abs', 'ROR abs', null,
  'BVS rel', 'ADC izy', null, null, null, 'ADC zpx', 'ROR zpx', null,
  'SEI imp', 'ADC aby', null, null, null, 'ADC abx', 'ROR abx', null,
  null, 'STA izx', null, null, 'STY zp', 'STA zp', 'STX zp', null,
  'DEY imp', null, 'TXA imp', null, 'STY abs', 'STA abs', 'STX abs', null,
  'BCC rel', 'STA izy', null, null, 'STY zpx', 'STA zpx', 'STX zpy', null,
  'TYA imp', 'STA aby', 'TXS imp', null, null, 'STA abx', null, null,
  'LDY imm', 'LDA izx', 'LDX imm', null, 'LDY zp', 'LDA zp', 'LDX zp', null,
  'TAY imp', 'LDA imm', 'TAX imp', null, 'LDY abs', 'LDA abs', 'LDX abs', null,
  'BCS rel', 'LDA izy', null, null, 'LDY zpx', 'LDA zpx', 'LDX zpy', null,
  'CLV imp', 'LDA aby', 'TSX imp', null, 'LDY abx', 'LDA abx', 'LDX aby', null,
  'CPY imm', 'CMP izx', null, null, 'CPY zp', 'CMP zp', 'DEC zp', null,
  'INY imp', 'CMP imm', 'DEX imp', null, 'CPY abs', 'CMP abs', 'DEC abs', null,
  'BNE rel', 'CMP izy', null, null, null, 'CMP zpx', 'DEC zpx', null,
  'CLD imp', 'CMP aby', null, null, null, 'CMP abx', 'DEC abx', null,
  'CPX imm', 'SBC izx', null, null, 'CPX zp', 'SBC zp', 'INC zp', null,
  'INX imp', 'SBC imm', 'NOP imp', null, 'CPX abs', 'SBC abs', 'INC abs', null,
  'BEQ rel', 'SBC izy', null, null, null, 'SBC zpx', 'INC zpx', null,
  'SED imp', 'SBC aby', null, null, null, 'SBC abx', 'INC abx', null,
];
const SIZE = { imp: 1, acc: 1, imm: 2, zp: 2, zpx: 2, zpy: 2, izx: 2, izy: 2, rel: 2, abs: 3, abx: 3, aby: 3, ind: 3 };

export const hex = (n, width = 2) => n.toString(16).toUpperCase().padStart(width, '0');

function operand(mode, lo, hi, addr) {
  const word = hex((hi << 8) | lo, 4);
  switch (mode) {
    case 'acc': return 'A';
    case 'imm': return `#$${hex(lo)}`;
    case 'zp': return `$${hex(lo)}`;
    case 'zpx': return `$${hex(lo)},X`;
    case 'zpy': return `$${hex(lo)},Y`;
    case 'abs': return `$${word}`;
    case 'abx': return `$${word},X`;
    case 'aby': return `$${word},Y`;
    case 'ind': return `($${word})`;
    case 'izx': return `($${hex(lo)},X)`;
    case 'izy': return `($${hex(lo)}),Y`;
    case 'rel': return `$${hex((addr + 2 + (lo < 128 ? lo : lo - 256)) & 0xffff, 4)}`;
    default: return '';
  }
}

export function disassemble(data, start) {
  const lines = [];
  for (let pc = 0; pc < data.length;) {
    const addr = start + pc;
    const [name, mode] = (OPS[data[pc]] ?? '??? imp').split(' ');
    const size = SIZE[mode];
    const bytes = [...data.subarray(pc, pc + size)];
    const whole = bytes.length === size;
    const text = whole ? `${name} ${operand(mode, bytes[1] ?? 0, bytes[2] ?? 0, addr)}`.trimEnd() : '???';
    lines.push(`${hex(addr, 4)}: ${bytes.map((b) => hex(b)).join(' ').padEnd(10)} ${text}`);
    pc += size;
  }
  return lines.join('\n');
}
