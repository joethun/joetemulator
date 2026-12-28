// SPDX-License-Identifier: GPL-2.0-or-later
import {readDiscKeyFromFile} from './devices/aot-cache.js';
import {planDiscInWorker} from './devices/aot-plan-worker.js';
import {AotOptimizer} from './devices/aot-optimizer.js';
import {createAotAssemblerClient} from './devices/aot-assembler-worker.js';
import {coreAotKeyParts, coreAssembleOptions, coreHeapBases, coreRegionTranslator,
  yieldToEventLoop} from './devices/aot-orchestrator.js';
import {regionHeapOfBytes} from './devices/aot-region-module.js';
import {probeWasmFeatures} from './devices/wasm-feature-probe.js';
import {regionSession} from './region-session.js';
import {regionWarmup} from './region-warmup.js';
import {createRegionQueue} from './region-queue.js';
import {changedWords, guestReader, linkedModules, moduleImage, touches} from './linked-modules.js';
import {guestPcAddress, startHotSampler} from './devices/aot-hot-sampler.js';
import {createCoverage, createHotCode, openMemory, plannedFunctions} from './hot-code.js';

// What regions nobody has seen running yet may take of the session's budget
// (compiler/src/regions.rs). The rest is for what turns out to be hot.
const maxAhead = 128 << 20;
// How long a region stays before it may give way to one that runs more, and how
// long it takes for half of what the game was seen doing to be forgotten.
const minStayMs = 20000, coolMs = 10000;

async function policy(signal) {
  const response = await fetch(new URL('./region-policy.wasm', import.meta.url), {signal});
  if (!response.ok) throw Error('Region policy unavailable');
  const {instance} = await WebAssembly.instantiateStreaming(response, {});
  return instance.exports.region_bytes;
}

// Compile only the mounted file against this live engine. There is deliberately
// no persistent cache or loader. The CPU owns installation and revalidation.
export function beginRegions(core, file, busy) {
  return beginRegionPlan(core, busy, async signal => {
    const discKey = await readDiscKeyFromFile(file);
    if (!discKey || signal.aborted) return;
    return {discKey, plan:await planDiscInWorker(file)};
  });
}

function planModuleImage(image, held, signal) {
  return new Promise(resolve => {
    const worker = new Worker(new URL('./module-planner.js', import.meta.url), {type:'module'});
    const finish = plan => {
      signal.removeEventListener('abort', cancel);
      worker.terminate();
      resolve(plan);
    };
    const cancel = () => finish(null);
    signal.addEventListener('abort', cancel, {once:true});
    worker.onmessage = ({data}) => finish(data);
    worker.onerror = worker.onmessageerror = cancel;
    worker.postMessage({...image, held});
  });
}

// Compiles the modules the game links, as it links them, and again what is
// rewritten in them. `compile` resolves to the regions made from a plan, each
// with its functions' code ranges, and whether that is all of them. In between,
// `idle` compiles anything else the game runs. Runs until the signal aborts.
async function followModules(core, ram, signal, coverage, compile, idle) {
  const read = guestReader(core, ram);
  const tracked = new Map(); // by module key: the code compiled and its regions
  let listed = new Set();
  async function update(module, regions) {
    const entry = {regions, functions:regions.flatMap(({functions}) => functions),
      image:moduleImage(core, ram, read, module), complete:true};
    tracked.set(module.key, entry);
    const plan = await planModuleImage(entry.image,
      regions.flatMap(({functions}) => functions.map(([[start]]) => start)), signal);
    if (!plan) return;
    const planned = plannedFunctions(plan).map(({ranges}) => ranges);
    entry.functions.push(...planned);
    coverage.mark(planned);
    const made = await compile(plan);
    coverage.clear(made.declined); // until it runs
    entry.regions = [...regions, ...made.regions];
    entry.complete = made.complete;
  }
  while (!signal.aborted) {
    const modules = linkedModules(read);
    // OSLink lists a module before it is done writing to it.
    const settled = modules.filter(({key}) => listed.has(key));
    listed = new Set(modules.map(({key}) => key));
    for (const [key, {regions, functions}] of tracked) {
      if (listed.has(key)) continue;
      tracked.delete(key);
      coverage.clear(functions);
      for (const region of regions) region.release();
    }
    let busy = false;
    for (const module of settled) {
      if (signal.aborted) return;
      const entry = tracked.get(module.key);
      if (!entry) {
        await update(module, []);
        busy = true;
        break;
      }
      const words = changedWords(core, ram, entry.image);
      if (!words.length) continue;
      // The core drops a whole region for one changed function.
      const kept = [];
      for (const region of entry.regions) {
        if (region.functions.some(ranges => touches(words, ranges))) region.release();
        else kept.push(region);
      }
      if (kept.length < entry.regions.length || !entry.complete) {
        coverage.clear(entry.functions);
        coverage.mark(kept.flatMap(({functions}) => functions));
        await update(module, kept);
        busy = true;
        break;
      }
      entry.image = moduleImage(core, ram, read, module);
    }
    if (!busy && !await idle()) await new Promise(resolve => setTimeout(resolve, 250));
  }
}

// The host owns discovery and disc access. Both hosts share translation,
// memory limits, compilation identity and the same CPU install queue.
export function beginRegionPlan(core, busy, prepare) {
  return regionSession(busy, async (signal, access, warmup) => {
    if (!probeWasmFeatures().tailCall) return;
    const quote = await policy(signal);
    signal.throwIfAborted();
    const result = await prepare(signal);
    if (!result) return;
    const {discKey, plan} = result;
    await access();
    if (!core._DolphinWeb_AotRamReady()) return;
    const keyParts = coreAotKeyParts(core);
    const {helperNames, assemble} = coreAssembleOptions(core);
    const layout = core._DolphinWeb_AotLayoutHash() >>> 0;
    const [ram, l1] = coreHeapBases(core);
    if (!keyParts || !layout || !ram || !l1 || typeof quote !== 'function') return;
    const queue = createRegionQueue(core, quote);
    const translator = coreRegionTranslator(core, {
      helperNames, mask:keyParts.codegenMask, sliceMs:4,
      async yieldNow() {
        await yieldToEventLoop();
        await access();
      }
    });
    if (!translator) return;
    // Shows what the game is running.
    const sampler = startHotSampler({buffer:core.HEAPU8.buffer, pcAddress:guestPcAddress(core), periodMs:2, postMs:250});
    signal.addEventListener('abort', () => sampler?.stop(), {once:true});
    // The page's own thread also paces the game. Leave it only the translation,
    // which needs the engine and comes in slices.
    const assembleOptions = {...assemble, fragmentEntries:Boolean(keyParts.codegenMask & (1 << 16))};
    const assemblers = []; // not in use
    function takeAssembler() {
      const assembler = assemblers.pop() ?? createAotAssemblerClient({options:assembleOptions});
      signal.addEventListener('abort', assembler.terminate, {once:true});
      return assembler;
    }
    let stale = 0, warmed = 0;
    let hot;
    // With cores to spare, regions are prepared side by side.
    const lanes = navigator.hardwareConcurrency >= 8 ? 3 : 1;
    const warmers = [warmup], warming = new Set();
    // Compiles a region away from the CPU's thread, which then installs it much
    // faster. That goes for all of them: the engine otherwise compiles functions
    // as they are first called, many at once whenever a new scene starts.
    async function warm(bytes) {
      // Loading a state ends the first warm-up, and so does a slow computer.
      // What is found while the game runs is still better compiled ahead.
      if (warmup.closed() && !hot) return;
      for (const [i, warmer] of warmers.entries()) if (warmer.closed()) {
        warmed += warmer.completed();
        warmers.splice(i, 1);
        break;
      }
      if (warmers.length < lanes) warmers.push(regionWarmup(signal));
      const next = warmers.shift();
      warmers.push(next);
      await next.offer(bytes);
    }
    const coverage = createCoverage();
    let hits = new Map(); // how often the game was seen at each address
    const heat = new Float32Array(0x1800000 >>> 6); // the same by 64 bytes, less with time
    let cooled = performance.now();
    function heatOf(functions) {
      let sum = 0;
      for (const ranges of functions) for (const [start, end] of ranges)
        for (let i = (start & 0x3fffffff) >>> 6; i <= ((end - 1) & 0x3fffffff) >>> 6; ++i) sum += heat[i];
      return sum;
    }
    // The regions the CPU has, or is about to.
    const held = new Set();
    function hold({entries}, functions, charge) {
      const region = {functions, bytes:charge.bytes, since:performance.now(),
        release() { if (held.delete(region)) queue.release(charge); },
        evict() {
          region.release();
          coverage.clear(functions); // for when it runs again
          core._DolphinWeb_AotEvictRegion(entries[0]);
        }
      };
      held.add(region);
      return region;
    }
    // A game goes on to other code: what it ran in its menus gives way to its
    // levels, the least used for its size first, and never for less than twice
    // its use. Whether there is room for the region then.
    function makeRoom(region, use) {
      if (queue.fits(region)) return true;
      if (!queue.fits(region, true)) return false;
      const before = performance.now() - minStayMs;
      const others = [...held].filter(({since}) => since < before)
        .map(other => ({other, use:heatOf(other.functions)}))
        .sort((a, b) => a.use / a.other.bytes - b.use / b.other.bytes);
      let lost = 0;
      for (const {other, use:less} of others) {
        lost += less;
        if (2 * lost > use) return false;
        other.evict();
        if (queue.fits(region)) return true;
      }
      return false;
    }
    function look() {
      const seen = sampler?.drain() ?? [];
      hot?.note(seen);
      if (performance.now() - cooled > coolMs) {
        cooled = performance.now();
        for (let i = 0; i < heat.length; ++i) heat[i] /= 2;
      }
      if (hits.size > 20000) hits = new Map();
      for (const [pc, count] of seen) {
        hits.set(pc, (hits.get(pc) ?? 0) + count);
        heat[(pc & 0x3fffffff) >>> 6] += count;
      }
    }
    // Resolves to the regions made, the functions left out for the budget, and
    // whether there was no room for any that the game runs.
    async function compile(plan) {
      const regions = [], declined = [], installs = [];
      let full = false;
      const assembler = takeAssembler();
      const optimizer = new AotOptimizer({
        discKey, keyParts, translator, buildPlan:() => plan, maxNotReadyWaits:3,
        assembleOptions, assemble:assembler.assemble,
        // The next region is assembled while this one warms up.
        async compile() {
          while (warming.size >= lanes) await Promise.race(warming).catch(() => {});
          return {module:true};
        },
        // The optimizer offers each result to the installer before its optional
        // write. Do not retain another copy of any module or read cached code.
        openCache:() => ({put:() => ({failed:[]})}),
        install(region) {
          const job = warm(region.bytes).then(() => submit(region)).finally(() => warming.delete(job));
          warming.add(job);
          installs.push(job);
          job.catch(() => {}); // for whoever waits for them all
        }
      });
      function submit(region) {
        if (signal.aborted) return;
        if (busy()) { ++stale; return; }
        const current = coreAotKeyParts(core);
        const bases = coreHeapBases(core);
        const heap = regionHeapOfBytes(region.bytes);
        if (current.compilerVersion !== keyParts.compilerVersion ||
            current.codegenMask !== keyParts.codegenMask || region.layout !== layout ||
            (core._DolphinWeb_AotLayoutHash() >>> 0) !== layout ||
            ram !== bases[0] || l1 !== bases[1] || heap?.ramBase !== ram || heap.l1Base !== l1) {
          ++stale;
          return;
        }
        const functions = region.members.map(({ranges}) => ranges);
        const use = heatOf(functions), ahead = !use;
        if (ahead ? queue.snapshot().bytes > maxAhead || !queue.fits(region) : !makeRoom(region, use)) {
          full ||= !ahead;
          queue.decline();
          declined.push(...functions);
          return;
        }
        if (!queue.push(region, bases)) return;
        regions.push(hold(region, functions, queue.charge()));
        // The CPU checks each region against memory before running it, so
        // the first ones needn't wait for the last.
        core._DolphinWeb_JitSetRegionsEnabled(1);
      }
      let done;
      optimizer.addEventListener('optimization-done', event => { done = event.detail; });
      const timer = setInterval(() => {
        look();
        optimizer.prioritize([...hits]);
      }, 500);
      const cancel = () => optimizer.cancel();
      signal.addEventListener('abort', cancel);
      try {
        await optimizer.start({resume:false});
        await Promise.all(installs);
        return {done, regions, declined, full};
      } finally {
        clearInterval(timer);
        assembler.idle();
        assemblers.push(assembler);
        signal.removeEventListener('abort', cancel);
      }
    }
    const {done, regions, declined} = plan ? await compile(plan) : {regions:[], declined:[]};
    return {
      done, stale, totals:{...queue.snapshot(), warmed:warmers.reduce((n, warmer) => n + warmer.completed(), warmed)},
      async follow() {
        const more = async plan => {
          const {done, ...made} = await compile(plan);
          return {...made, complete:done?.deferred === 0};
        };
        hot = createHotCode(core, ram, signal, coverage, more, {plan, regions, declined}, await openMemory(discKey), lanes);
        return followModules(core, ram, signal, coverage, more, () => {
          look();
          return hot.step();
        });
      },
      live:() => ({...queue.snapshot(), stale, warmed:warmers.reduce((n, warmer) => n + warmer.completed(), warmed)})
    };
  }, () => core._DolphinWeb_JitSetRegionsEnabled(1));
}
