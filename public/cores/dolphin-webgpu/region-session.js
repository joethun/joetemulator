// SPDX-License-Identifier: GPL-2.0-or-later
import {regionWarmup} from './region-warmup.js';

// JSPI can yield while a command owns Dolphin. Check on resumption as
// well as on entry. Only the CPU can install or invalidate submitted code.
export function regionSession(busy, prepare, enable) {
  const controller = new AbortController();
  const {signal} = controller;
  // A restore can arrive during disc discovery, before the first offer.
  // Close the lazy worker permanently without cancelling CPU translation.
  const warmup = regionWarmup(signal);
  let status = {state:'preparing'};
  let live;
  const start = performance.now();
  async function access() {
    while (!signal.aborted && busy()) await new Promise(resolve => setTimeout(resolve, 10));
    signal.throwIfAborted();
  }
  async function run() {
    const result = await prepare(signal, access, warmup);
    await access();
    const {done, totals, stale} = result ?? {};
    // The pinned optimizer can return without a completion event on fatal
    // errors or readiness timeout, even after some successful submissions.
    const ready = done && totals.modules > 0 &&
      done.total === done.compiled + done.deferred + done.refused &&
      done.compiled === totals.modules + totals.declined + totals.invalid + stale;
    if (ready) enable();
    status = {state:ready ? 'ready' : 'fallback', ...totals, stale,
      total:done?.total, compiled:done?.compiled, refused:done?.refused,
      deferred:done?.deferred, ms:Math.round(performance.now() - start)};
    live = result?.live;
    // More to compile may come for as long as the session lasts, even when the
    // boot executable gave nothing.
    await result?.follow?.();
  }
  void run().catch(() => { status = {...status, state:'failed'}; }).finally(warmup.close);
  return {metrics:() => ({...status, ...live?.()}), stopWarmup:warmup.close, close:() => controller.abort()};
}
