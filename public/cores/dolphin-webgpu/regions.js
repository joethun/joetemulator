// SPDX-License-Identifier: GPL-2.0-or-later
import {readDiscKeyFromFile} from './devices/aot-cache.js';
import {planDiscInWorker} from './devices/aot-plan-worker.js';
import {AotOptimizer} from './devices/aot-optimizer.js';
import {coreAotKeyParts, coreAssembleOptions, coreHeapBases, coreRegionTranslator,
  yieldToEventLoop} from './devices/aot-orchestrator.js';
import {regionHeapOfBytes} from './devices/aot-region-module.js';
import {probeWasmFeatures} from './devices/wasm-feature-probe.js';
import {regionSession} from './region-session.js';
import {createRegionQueue} from './region-queue.js';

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
    let stale = 0;
    const optimizer = new AotOptimizer({
      discKey, keyParts, translator, buildPlan:() => plan, maxNotReadyWaits:3,
      assembleOptions:{...assemble, fragmentEntries:Boolean(keyParts.codegenMask & (1 << 16))},
      // The optimizer offers each result to the installer before its optional
      // write. Do not retain another copy of any module or read cached code.
      openCache:() => ({put:() => ({failed:[]})}),
      install(region) {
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
        if (queue.push(region, bases)) warmup.offer(region.bytes);
      }
    });
    let done;
    optimizer.addEventListener('optimization-done', event => { done = event.detail; });
    const cancel = () => optimizer.cancel();
    signal.addEventListener('abort', cancel);
    try {
      await optimizer.start({resume:false});
      return {done, totals:{...queue.snapshot(), warmed:warmup.completed()}, stale};
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }, () => core._DolphinWeb_JitSetRegionsEnabled(1));
}
