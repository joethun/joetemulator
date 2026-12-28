// SPDX-License-Identifier: GPL-2.0-or-later
// Many games keep little more than a loader in the boot executable and link
// the rest at run time as REL modules. OSLink lists the linked modules at a
// fixed address, for GameCube and Wii alike, with their code in place in
// memory: planning from there needs no disc and covers compressed files.
import {readLinkedModules, REL_MODULE_ID_BASE} from './devices/aot-rel.js';

const ramSize = 0x1800000;
const maxModules = 256;
const maxImage = 24 << 20;
const R_DOLPHIN_NOP = 201, R_DOLPHIN_SECTION = 202, R_DOLPHIN_END = 203;

// Reads a word of MEM1 by effective address. Undefined outside of it.
export function guestReader(core, ram) {
  const view = new DataView(core.HEAPU8.buffer, ram, ramSize);
  return address => {
    const offset = address & 0x3fffffff;
    return offset + 4 <= ramSize && !(offset & 3) ? view.getUint32(offset) : undefined;
  };
}

// The modules that hold code. The key changes when one is linked anew.
export function linkedModules(read) {
  return readLinkedModules(read, {max:maxModules}).flatMap(({id, address, sections}) => {
    const mapped = sections.filter(({address, size}) => address >= 0x80000000 && size >= 4 &&
      !(address & 3) && read(address) !== undefined && read((address + size - 4) & ~3) !== undefined);
    const code = mapped.filter(({exec}) => exec);
    if (!code.length || mapped.reduce((sum, {size}) => sum + size, 0) > maxImage) return [];
    return [{id, address, sections:mapped,
      key:[id, address, ...code.map(({address, size}) => address + '+' + size)].join('/')}];
  });
}

// Words OSLink writes again whenever the module they refer to comes or goes.
export function externalWords(read, {id, address, sections}) {
  const words = [];
  const table = read(address + 0x28), size = read(address + 0x2c);
  if (!table || !size || size > 8 * maxModules) return words;
  const bases = new Map(sections.map(({index, address}) => [index, address]));
  for (let entry = table; entry < table + size; entry += 8) {
    const target = read(entry);
    if (target === undefined) return words;
    if (target === 0 || target === id) continue;
    let base, offset = 0;
    for (let at = read(entry + 4), left = maxImage / 8; at && left; at += 8, --left) {
      const head = read(at);
      if (head === undefined) break;
      const type = (head >>> 8) & 0xff;
      if (type === R_DOLPHIN_END) break;
      if (type === R_DOLPHIN_SECTION) {
        base = bases.get(head & 0xff);
        offset = 0;
        continue;
      }
      offset += head >>> 16;
      if (type !== R_DOLPHIN_NOP && base !== undefined) words.push((base + offset & ~3) >>> 0);
    }
  }
  return words;
}

// A copy of a module for the planner. The header names its entry points,
// which hold addresses since it was linked.
export function moduleImage(core, ram, read, module) {
  return {
    id:REL_MODULE_ID_BASE + module.id,
    entryPoints:[0x34, 0x38, 0x3c].map(offset => read(module.address + offset) ?? 0),
    external:externalWords(read, module),
    segments:module.sections.map(({index, address, size, exec}) => {
      const start = ram + (address & 0x3fffffff);
      return {start:address, exec, name:'section' + index, bytes:core.HEAPU8.slice(start, start + (size & ~3))};
    })
  };
}

// The addresses of code words that are no longer what the image holds.
export function changedWords(core, ram, {segments}) {
  const words = [];
  for (const {start, exec, bytes} of segments) {
    if (!exec) continue;
    const before = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.length >> 2);
    const now = new Uint32Array(core.HEAPU8.buffer, ram + (start & 0x3fffffff), before.length);
    for (let i = 0; i < now.length; ++i) if (now[i] !== before[i]) words.push(start + 4 * i);
  }
  return words;
}

// Whether any of the sorted words lies in the ranges.
export function touches(words, ranges) {
  return ranges.some(([start, end]) => {
    let low = 0, high = words.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (words[middle] < start) low = middle + 1; else high = middle;
    }
    return words[low] < end;
  });
}
