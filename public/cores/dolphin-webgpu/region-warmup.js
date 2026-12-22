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
    pending.length = 0;
  }
  if (signal.aborted) close();
  else signal.addEventListener('abort', close, {once:true});

  function completed({data}) {
    if (stopped) return;
    if (!pending.length || data !== true) return close();
    ++warmed;
    bytes -= pending.shift();
    clearTimeout(timer);
    if (pending.length) timer = setTimeout(close, stallMs);
  }

  function offer(code) {
    if (stopped || pending.length >= maxPending || code.byteLength > maxBytes - bytes) return;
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
      bytes += copy.byteLength;
      pending.push(copy.byteLength);
      worker.postMessage(copy, [copy.buffer]);
    } catch {
      // A blocked worker or allocation failure leaves the CPU path intact.
      close();
    }
  }
  return {offer, close, completed:() => warmed};
}
