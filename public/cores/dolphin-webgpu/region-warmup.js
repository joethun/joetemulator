// SPDX-License-Identifier: GPL-2.0-or-later
// Keep the compiler off the critical path. The worker handles one message
// at a time in order. Its only reply is whether it visited the entry points.
const maxPending = 16;
const maxBytes = 16 * 1024 * 1024;
const stallMs = 2000;

function startWorker() {
  return new Worker(new URL('./region-compiler.js', import.meta.url), {type:'module'});
}

export function regionWarmup(signal, spawn = startWorker) {
  const pending = [];
  let worker, timer, stopped = false;
  let bytes = 0, warmed = 0;

  function close() {
    if (stopped) return;
    stopped = true;
    signal.removeEventListener('abort', close);
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
    for (const {resolve} of pending.splice(0)) resolve(false);
  }
  if (signal.aborted) close();
  else signal.addEventListener('abort', close, {once:true});

  function completed({data}) {
    if (stopped) return;
    if (!pending.length || data !== true) return close();
    ++warmed;
    const {length, resolve} = pending.shift();
    bytes -= length;
    resolve(true);
    clearTimeout(timer);
    if (pending.length) timer = setTimeout(close, stallMs);
  }

  // Resolves once the region is compiled, or at once when it won't be.
  function offer(code) {
    if (stopped || pending.length >= maxPending || code.byteLength > maxBytes - bytes) return Promise.resolve(false);
    try {
      if (!worker) {
        worker = spawn();
        worker.onmessage = completed;
        worker.onerror = event => { event.preventDefault(); close(); };
        worker.onmessageerror = close;
      }
      // Never transfer the translator's buffer, surrounding bytes or a heap.
      const copy = new Uint8Array(code);
      if (!pending.length) timer = setTimeout(close, stallMs);
      const {promise, resolve} = Promise.withResolvers();
      const {length} = copy;
      bytes += length;
      pending.push({length, resolve});
      worker.postMessage(copy, [copy.buffer]);
      return promise;
    } catch {
      // A blocked worker or allocation failure leaves the CPU path intact.
      close();
      return Promise.resolve(false);
    }
  }
  return {offer, close, completed:() => warmed, closed:() => stopped};
}
