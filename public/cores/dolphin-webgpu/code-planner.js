// SPDX-License-Identifier: GPL-2.0-or-later
// Finds the functions of code that is in memory but in no file a planner could
// read, a window of memory at a time, and plans the ones the game runs.
import {CONF_POINTER, EDGE, discover} from './devices/aot-discovery.js';
import {GuestImage} from './devices/aot-image.js';
import {buildPlan, planModule, regionHash, regionSha256} from './devices/aot-plan.js';
import {isValidInstruction} from './devices/aot-ppc.js';

export const ramStart = 0x80000000, ramSize = 0x1800000;
// Small enough to analyse in a fraction of a second.
export const windowSize = 1 << 20;
const pageSize = 0x1000;
const idBase = 0x40000;
const blr = 0x4e800020;
// How functions start: stwu r1 or mflr r0.
const isPrologue = w => (w & 0xffff8000) >>> 0 === 0x94218000 || w === 0x7c0802a6;
const isJump = w => w >>> 26 === 18 && !(w & 1);

// Tables of numbers and pointers mostly decode as instructions too, but only
// code is full of branches to places nearby.
function looksLikeCode(read, page) {
  let valid = 0, branches = 0;
  for (let at = page; at < page + pageSize; at += 4) {
    const w = read(at);
    if (w === 0 || isValidInstruction(w)) ++valid;
    if (w === blr) ++branches;
    else if (w >>> 26 === 18 && !(w & 2)) {
      const target = at + ((w << 6) >> 6 & ~3);
      if (target >= ramStart && target < ramStart + ramSize) ++branches;
    } else if (w >>> 26 === 16 && !(w & 2) && Math.abs((w << 16) >> 16) < pageSize) ++branches;
  }
  return valid >= 0.97 * pageSize / 4 && branches >= 0.02 * pageSize / 4;
}

// Where a window starts: after the function that crosses its edge, which is the
// last of the window before.
function edge(read, at) {
  if (at <= ramStart || at >= ramStart + ramSize) return at;
  if (isPrologue(read(at)) && (read(at - 4) === 0 || read(at - 4) === blr || isJump(read(at - 4)))) return at;
  for (let a = at; a < at + 0x10000 && a + 8 < ramStart + ramSize; a += 4) {
    if (read(a) !== blr && !isJump(read(a))) continue;
    let next = a + 4;
    while (read(next) === 0 && next < a + 0x24) next += 4;
    if (isPrologue(read(next))) return next;
  }
  return at;
}

// The functions of the code in a window. `memory` holds all of MEM1.
export function analyseWindow(memory, window) {
  const view = new DataView(memory.buffer, memory.byteOffset, memory.byteLength);
  const read = at => view.getUint32(at - ramStart);
  const from = edge(read, ramStart + window * windowSize), to = edge(read, ramStart + (window + 1) * windowSize);
  const exec = [];
  for (let page = from - from % pageSize; page < to; page += pageSize) {
    if (!looksLikeCode(read, page)) continue;
    // Code seldom starts or ends with a page.
    const start = Math.max(from, page - pageSize), end = Math.min(to, page + 2 * pageSize);
    const last = exec.at(-1);
    if (last && start <= last[1]) last[1] = end; else exec.push([start, end]);
  }
  if (!exec.length) return null;
  const segments = [];
  let at = ramStart;
  const add = (start, end, exec) => {
    if (start < end) segments.push({start, exec, name:'', bytes:memory.subarray(start - ramStart, end - ramStart)});
  };
  for (const [start, end] of exec) {
    add(at, start, false);
    add(start, end, true);
    at = end;
  }
  add(at, ramStart + ramSize, false);
  const image = new GuestImage(segments);
  // Where functions start, going by calls from anywhere, tables of functions and
  // where others end. Memory also holds plenty of return addresses, which point
  // into the middle of one. Guesses alone leave out all that jump to another
  // window: discovery takes that for a sign of data.
  const starts = new Set();
  const begins = at => {
    if (isPrologue(read(at))) return true;
    const before = at > ramStart ? read(at - 4) : 0;
    return before === 0 || before === blr || isJump(before);
  };
  const consider = target => {
    if (target < from || target >= to || target & 3 || starts.has(target) || !image.isExec(target)) return;
    if (read(target) !== 0 && begins(target)) starts.add(target);
  };
  for (let a = ramStart; a < ramStart + ramSize; a += 4) {
    const w = read(a);
    consider(w >>> 26 === 18 && (w & 3) === 1 ? a + ((w << 6) >> 6 & ~3) : w);
  }
  for (const {start, end} of image.execSegments) for (let a = start; a < end; a += 4)
    if (isPrologue(read(a)) && a > ramStart && !isPrologue(read(a - 4)) && begins(a)) {
      const before = read(a - 4);
      if (before === 0 || before === blr || isJump(before)) starts.add(a);
    }
  const found = discover(image, {pointerScan:false,
    entryPoints:[...starts].map(addr => ({addr, source:'start', confidence:CONF_POINTER}))});
  // The hashes are left for the functions that get picked.
  const module = planModule(found, {id:idBase + window, kind:'rel'});
  const ranges = module.functions.flatMap(({ranges}, i) => ranges.map(([start, end]) => [start, end, i]))
    .sort((a, b) => a[0] - b[0]);
  // These stay around: a program can take a dozen windows.
  for (const table of [module.blocks, module.edges])
    for (const [name, values] of Object.entries(table)) table[name] = (name === 'func' ? Int32Array : Uint32Array).from(values);
  module.jumpTables = module.indirectSites = [];
  const callees = new Map();
  const {from:callers, to:called, kind} = module.edges;
  for (let i = 0; i < callers.length; ++i) {
    if (kind[i] !== EDGE.call && kind[i] !== EDGE.tail) continue;
    const a = module.blocks.func[callers[i]], b = module.blocks.func[called[i]];
    if (a < 0 || b < 0 || a === b) continue;
    if (!callees.has(a)) callees.set(a, new Set());
    callees.get(a).add(b);
  }
  return {from, module, ranges, callees, code:exec.map(([start, end]) => ({start, exec:true,
    bytes:memory.slice(start - ramStart, end - ramStart)}))};
}

function functionAt(ranges, pc) {
  let low = 0, high = ranges.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ranges[middle][1] <= pc) low = middle + 1; else high = middle;
  }
  return ranges[low]?.[0] <= pc ? ranges[low][2] : -1;
}

// A plan of the functions seen running, `hits` counting how often each address
// was, and of what they call: calls within a region are the cheapest. `held`
// says whether the function at an address was planned before.
export function pickFunctions({module, ranges, callees, code}, hits, held) {
  const heat = new Map();
  const warm = (index, count) => heat.set(index, (heat.get(index) ?? 0) + count);
  for (const [pc, count] of hits) {
    const index = functionAt(ranges, pc);
    if (index >= 0) warm(index, count);
  }
  for (const index of [...heat.keys()]) for (const callee of callees.get(index) ?? []) if (!heat.has(callee)) heat.set(callee, 0);
  const picked = [...heat.keys()].filter(index => !held(module.functions[index].entry)).sort((a, b) => a - b);
  if (!picked.length) return null;
  const image = new GuestImage(code);
  const read32 = at => image.read32(at);
  const renumbered = new Map(picked.map((index, i) => [index, i]));
  const blocks = {start:[], end:[], func:[]}, moved = new Map();
  for (let i = 0; i < module.blocks.start.length; ++i) {
    const func = renumbered.get(module.blocks.func[i]);
    if (func === undefined) continue;
    moved.set(i, blocks.start.length);
    blocks.start.push(module.blocks.start[i]);
    blocks.end.push(module.blocks.end[i]);
    blocks.func.push(func);
  }
  const edges = {from:[], to:[], kind:[]};
  for (let i = 0; i < module.edges.from.length; ++i) {
    const from = moved.get(module.edges.from[i]), to = moved.get(module.edges.to[i]);
    if (from === undefined || to === undefined) continue;
    edges.from.push(from);
    edges.to.push(to);
    edges.kind.push(module.edges.kind[i]);
  }
  return buildPlan({modules:[{...module, blocks, edges,
    functions:picked.map(index => {
      const f = module.functions[index];
      return {...f, profileHits:heat.get(index), hash:regionHash(read32, f.ranges), sha256:regionSha256(read32, f.ranges)};
    })}]});
}

// Which planned functions are in memory as planned, and a copy of those.
export function presentFunctions(memory, functions) {
  const view = new DataView(memory.buffer, memory.byteOffset, memory.byteLength);
  const inside = ([start, end]) => start >= ramStart && end <= ramStart + ramSize;
  const present = functions.filter(({ranges, hash}) => ranges.every(inside) &&
    regionHash(at => view.getUint32(at - ramStart), ranges) === hash).map(({ranges}) => ranges);
  return {functions:present, code:present.flat().sort((a, b) => a[0] - b[0]).map(([start, end]) => ({start, exec:true,
    bytes:memory.slice(start - ramStart, end - ramStart)}))};
}

if (typeof self !== 'undefined' && typeof window === 'undefined') {
  const windows = new Map();
  let buffer, ram;
  // Shared with the running game: a copy, so that it holds still.
  const memory = () => new Uint8Array(buffer, ram, ramSize).slice();
  self.onmessage = ({data}) => {
    if (data.buffer) return void ({buffer, ram} = data);
    if (data.forget !== undefined) return void windows.delete(data.forget);
    if (data.present) return self.postMessage(presentFunctions(memory(), data.present));
    // `covered` starts a window early.
    const {covered} = data, first = ramStart + (data.window - 1) * windowSize;
    let {window, hits} = data, plan = null, code = null;
    const analyse = window => {
      if (windows.has(window)) return windows.get(window);
      windows.set(window, null);
      const known = analyseWindow(memory(), window);
      windows.set(window, known);
      code = known?.code ?? null;
      return known;
    };
    try {
      let known = analyse(window);
      const [before, after] = [hits.filter(([pc]) => pc < known?.from), hits.filter(([pc]) => !(pc < known?.from))];
      if (!after.length) known = analyse(--window);
      hits = after.length ? after : before;
      if (known) plan = pickFunctions(known, hits, entry => covered[(entry - first) >>> 2] === 1);
    } catch {
      // Not code the planner understands. The block compiler runs it.
    }
    self.postMessage({window, plan, code, seen:hits.map(([pc]) => pc)});
  };
}
