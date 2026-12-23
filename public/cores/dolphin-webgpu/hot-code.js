// SPDX-License-Identifier: GPL-2.0-or-later
// Some games boot a small loader that brings in the real program itself, or
// unpack code as they go. Nothing on the disc or in the list of linked modules
// gives that away, but where the game spends its time does.
import {changedWords, touches} from './linked-modules.js';

const ramSize = 0x1800000;
const windowSize = 1 << 20; // as code-planner.js divides memory
const offsetOf = address => address & 0x3fffffff;
const windowOf = address => Math.floor(offsetOf(address) / windowSize);
// The share of samples outside of all regions that is worth compiling for, and
// how many it takes to tell: at one every 2 ms, much of it is found at once and
// little is left to add up, for fewer and larger regions.
const minMissed = 60, minShare = 0.02, maxSamples = 5000;
const maxRemembered = 32768, saveMs = 10000, maxPart = 200;
// How long to wait once all the room there is goes to code that is running.
const fullMs = 10000;

// The instructions that have been offered to the region compiler.
export function createCoverage() {
  const words = new Uint8Array(ramSize >>> 2);
  const fill = (functions, value) => {
    for (const ranges of functions) for (const [start, end] of ranges)
      words.fill(value, offsetOf(start) >>> 2, offsetOf(end) >>> 2);
  };
  return {
    mark:functions => fill(functions, 1),
    clear:functions => fill(functions, 0),
    has:pc => words[offsetOf(pc) >>> 2] === 1,
    // From the window before to a little after: functions cross the edges.
    around(window) {
      const from = (window - 1) * windowSize, part = new Uint8Array((2 * windowSize + 0x20000) >>> 2);
      part.set(words.subarray(Math.max(0, from) >>> 2, (from + 4 * part.length) >>> 2), Math.max(0, -from) >>> 2);
      return part;
    }
  };
}

export const plannedFunctions = plan => plan.modules.flatMap(({functions}) => functions.filter(({hash}) => hash));

export function startPlanner(core, ram, signal) {
  const worker = new Worker(new URL('./code-planner.js', import.meta.url), {type:'module'});
  const waiting = []; // it answers in order
  let failed = false;
  const fail = () => {
    failed = true;
    worker.terminate();
    for (const settle of waiting.splice(0)) settle(null);
  };
  worker.onmessage = ({data}) => waiting.shift()?.(data);
  worker.onerror = worker.onmessageerror = fail;
  signal.addEventListener('abort', fail, {once:true});
  worker.postMessage({buffer:core.HEAPU8.buffer, ram});
  return {
    // Resolves to null once the worker is gone.
    ask:request => failed ? Promise.resolve(null) : new Promise(resolve => {
      waiting.push(resolve);
      worker.postMessage(request);
    }),
    forget:window => { if (!failed) worker.postMessage({forget:window}); }
  };
}

// Where the functions a disc's game was seen running are kept, by address, for
// the next time. They are only a hint: what is compiled is what's in memory.
export async function openMemory(discKey, root = navigator.storage?.getDirectory?.()) {
  const none = {addresses:[], save() {}};
  try {
    const dir = await (await root).getDirectoryHandle('dolphin-hot-code', {create:true});
    const file = await dir.getFileHandle(String(discKey).replace(/[^0-9A-Za-z_-]/g, '_').slice(0, 128), {create:true});
    const bytes = await (await file.getFile()).arrayBuffer();
    return {
      addresses:[...new Uint32Array(bytes.slice(0, bytes.byteLength & ~3))],
      async save(addresses) {
        try {
          const out = await file.createWritable();
          await out.write(Uint32Array.from(addresses.slice(-maxRemembered)));
          await out.close();
        } catch {
          // No room, or no access any more: found again next time.
        }
      }
    };
  } catch {
    return none;
  }
}

// `compile` makes regions of a plan. `boot` has the plan of the boot
// executable, if there is one, its regions and the functions left out of them
// for want of room: those wait here until they run, and a loader's code gives
// way to the program's. `lanes` windows are compiled side by side.
export function createHotCode(core, ram, signal, coverage, compile, boot, memory, lanes,
  planner = startPlanner(core, ram, signal), now = () => performance.now()) {
  const tracked = new Map(); // by window: a copy of its code, the functions planned and their regions
  let ignored = new Set(); // addresses that turned out to be in no function
  let missed = new Map(); // how often the game was seen at each address outside of regions
  let samples = 0, checked = 0, booted = false, fullUntil = 0;
  const running = new Map(); // by window
  const remembered = new Map(); // by window, what was hot in it last time
  for (const pc of memory.addresses) {
    if (!remembered.has(windowOf(pc))) remembered.set(windowOf(pc), []);
    remembered.get(windowOf(pc)).push(pc);
  }
  const seenHot = new Set(memory.addresses);
  let saved = seenHot.size, savedAt = now();

  function drop(entry, changed) {
    // The core drops a whole region for one changed function.
    const gone = entry.regions.filter(({functions}) => functions.some(changed));
    for (const region of gone) {
      region.release();
      coverage.clear(region.functions);
    }
    const lost = new Set(gone.flatMap(({functions}) => functions.map(([[start]]) => start)));
    coverage.clear(entry.functions.filter(changed));
    entry.regions = entry.regions.filter(region => !gone.includes(region));
    entry.functions = entry.functions.filter(ranges => !changed(ranges) && !lost.has(ranges[0][0]));
  }

  async function trackBoot() {
    booted = true;
    if (!boot.plan) return;
    const functions = plannedFunctions(boot.plan).map(({ranges, hash}) => ({ranges, hash}));
    const present = await planner.ask({present:functions});
    signal.throwIfAborted();
    if (!present) return;
    const entry = {code:present.code, regions:boot.regions, functions:functions.map(({ranges}) => ranges)};
    const starts = new Set(present.functions.map(([[start]]) => start));
    for (const [[start]] of boot.declined) starts.delete(start);
    drop(entry, ranges => !starts.has(ranges[0][0]));
    coverage.mark(entry.functions);
    tracked.set('boot', entry);
  }

  // The game may put other code where there was some.
  function check(key) {
    const entry = tracked.get(key);
    const words = changedWords(core, ram, {segments:entry.code});
    if (!words.length) return;
    drop(entry, ranges => touches(words, ranges));
    // Until it is analysed again, look after the functions that are left.
    entry.code = entry.functions.flat().sort((a, b) => a[0] - b[0]).map(([start, end]) => ({start, exec:true,
      bytes:core.HEAPU8.slice(ram + offsetOf(start), ram + offsetOf(end))}));
    planner.forget(key);
    ignored = new Set();
  }

  // Plans and compiles what the hits of a window say is hot in it.
  async function compileWindow(busiest, hits) {
    const answer = await planner.ask({window:busiest, hits, covered:coverage.around(busiest)});
    signal.throwIfAborted();
    const {window, plan, code, seen} = answer ?? {seen:hits.map(([pc]) => pc)};
    if ((plan || code) && !tracked.has(window)) tracked.set(window, {code:[], functions:[], regions:[]});
    const entry = tracked.get(window);
    if (code) entry.code = code;
    for (const pc of seen) missed.delete(pc);
    const left = new Set(); // functions, by address
    if (plan) {
      // A function at a window's edge may have come with the other one.
      for (const f of plannedFunctions(plan)) if (coverage.has(f.entry)) f.hash = null;
      const planned = plannedFunctions(plan), functions = planned.map(({ranges}) => ranges);
      for (const {entry, profileHits} of planned) if (profileHits > 0) seenHot.add(entry);
      coverage.mark(functions);
      entry.functions.push(...functions);
      if (functions.length) {
        const {regions, declined = [], full} = await compile(plan);
        entry.regions.push(...regions);
        // Nothing runs those faster yet. They come back when they are seen again.
        coverage.clear(declined);
        for (const ranges of declined) left.add(ranges[0][0]);
        entry.functions = entry.functions.filter(([[start]]) => !left.has(start));
        if (full) fullUntil = now() + fullMs;
      }
    }
    if (!left.size) for (const pc of seen) if (!coverage.has(pc)) ignored.add(pc);
  }

  function begin(window, hits) {
    const job = compileWindow(window, hits).finally(() => running.delete(window));
    running.set(window, job);
    job.catch(() => {}); // step() rethrows
  }

  // The windows with most of what the game has been running outside of regions,
  // once that is worth it.
  function missedWindows() {
    const windows = new Map();
    let total = 0;
    for (const [pc, count] of missed) {
      if (coverage.has(pc)) { missed.delete(pc); continue; }
      const window = windowOf(pc);
      if (!windows.has(window)) windows.set(window, {window, count:0, hits:[]});
      const entry = windows.get(window);
      entry.count += count;
      entry.hits.push([pc, count]);
      total += count;
    }
    if (total >= minMissed && total >= minShare * samples && now() >= fullUntil) return [...windows.values()].sort((a, b) => b.count - a.count);
    if (samples > maxSamples) {
      // Forget what the game did a while ago.
      samples /= 2;
      missed = new Map([...missed].map(([pc, count]) => [pc, count / 2]).filter(([, count]) => count >= 0.5));
    }
    return [];
  }

  // What was hot last time, in a window whose program is back.
  function rememberedPart() {
    for (const [window, addresses] of remembered) {
      if (!tracked.has(window)) continue;
      const part = addresses.splice(0, maxPart).filter(pc => !coverage.has(pc) && !ignored.has(pc));
      if (!addresses.length) remembered.delete(window);
      if (part.length) return {window, hits:part.map(pc => [pc, 0.01])};
    }
  }

  return {
    note(entries) {
      for (const [pc, count] of entries) {
        samples += count;
        if (!coverage.has(pc) && !ignored.has(pc)) missed.set(pc, (missed.get(pc) ?? 0) + count);
      }
    },
    // Compiles what the game has been running outside of regions, a few windows
    // at a time. Resolves to whether there may be more.
    async step() {
      if (!booted) {
        await trackBoot();
        // Until now the samples were taken against code that may be gone.
        samples = 0;
        missed = new Map();
        return true;
      }
      if (seenHot.size > saved && now() - savedAt > saveMs) {
        saved = seenHot.size;
        savedAt = now();
        void memory.save([...seenHot]);
      }
      const keys = [...tracked.keys()].filter(key => !running.has(key));
      if (keys.length) check(keys[checked++ % keys.length]);
      for (const {window, hits} of missedWindows()) {
        if (running.size >= lanes) break;
        if (!running.has(window)) begin(window, hits);
      }
      // Ahead of need, so only while nothing is needed.
      if (!running.size) {
        const part = rememberedPart();
        if (part) begin(part.window, part.hits);
      }
      if (!running.size) return false;
      await Promise.race([...running.values(), new Promise(resolve => setTimeout(resolve, 250))]);
      return true;
    }
  };
}
