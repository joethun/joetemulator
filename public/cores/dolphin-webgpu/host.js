// The window owns the display and starts the worker. GPU commands
// travel directly from Dolphin's pthreads to a separate replay worker via
// the shared WASM heap. Direct presentation sends only counters back here.
const frameBytes = 640 * 480 * 4;

// In direct mode RetroArch sees only a placeholder. Read the visible canvas
// on demand, including when the emulation is paused.
export async function capturePNG(canvas) {
  const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw Error('Dolphin canvas capture failed');
  return new Uint8Array(await png.arrayBuffer());
}

export function startDolphinGPU(runtime, onFailure, options = {}) {
  const {HEAPU8, PThread} = runtime;
  const threads = [...PThread.runningWorkers, ...PThread.unusedWorkers];
  const enable = (features, direct) => runtime._DolphinWeb_EnableWebGPU(features, Number(direct));
  runtime.presentation = createReplay(HEAPU8, threads, onFailure, {...options, enable});
  return runtime.presentation.ready;
}

export function createReplay(heap, threads, onFailure, {
  display = null, diagnostics = false, WorkerClass = Worker, enable
} = {}) {
  const pool = new Set(threads);
  const direct = display !== null;
  if (!direct && !enable) throw Error('Readback requires a pixel destination');
  const canvas = direct ? display.transferControlToOffscreen() : null;
  const worker = new WorkerClass(new URL('./replay.js', import.meta.url), {type:'module'});
  const stats = {direct, frames:0, readbacks:0, draws:0, presents:0,
    epoch:0, appliedEpoch:0, active:false};
  // Consumers recheck the two epochs on wake. No per-frame messages or
  // timers are needed, even when the restored session remains paused.
  const resetEvents = new EventTarget();
  const notifyReset = () => resetEvents.dispatchEvent(new Event('change'));
  let address, serial = 0, closed = false;
  let observer, barrier, barrierId = 0;
  const session = {};
  session.ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail('WebGPU initialization timed out'), 15000);
    function relay({data}) {
      if (data?.type === 'webgpu-cmd-ring') worker.postMessage(data);
    }
    function stop(reason) {
      if (closed) return;
      if (!stats.active) reject(reason ?? Error('Dolphin replay stopped before startup'));
      closed = true;
      observer = undefined;
      clearTimeout(timer);
      stats.active = false;
      notifyReset();
      barrier?.reject(Error('Dolphin replay stopped'));
      for (const thread of pool) thread.removeEventListener('message', relay);
      worker.terminate();
    }
    function fail(detail) {
      if (closed) return;
      const running = stats.active;
      const error = new Error('Dolphin WebGPU: ' + detail);
      stop(error);
      if (running) onFailure(error);
    }
    // Only the timing probe waits for this acknowledgment. The last
    // synchronous guest drain can delay delivery of earlier submissions.
    async function flush() {
      if (!direct || !diagnostics || !stats.active || barrier) throw Error('Presentation barrier unavailable');
      barrier = Promise.withResolvers();
      const timeout = setTimeout(() => barrier.reject(Error('Presentation barrier timed out')), 2000);
      try {
        worker.postMessage({type:'presentation-barrier', id:++barrierId});
        await barrier.promise;
      } finally {
        clearTimeout(timeout);
        barrier = undefined;
      }
    }
    // One presentation session owns canvas lifetime, timeline and optional
    // timing probes. A renderer never needs to know about GameManager.
    Object.assign(session, {
      stats, stop, flush, resetEvents,
      reset() {
        if (!stats.active) return;
        worker.postMessage({type:'restore', epoch:++stats.epoch});
        notifyReset();
      },
      observe(listener) {
        if (!direct || !diagnostics || !stats.active || observer) throw Error('Presentation probe unavailable');
        observer = listener;
        return () => { if (observer === listener) observer = undefined; };
      }
    });
    worker.onerror = e => fail(e.message || 'Worker error');
    worker.onmessageerror = () => fail('Invalid worker message');
    function receive(data) {
      if (closed) return;
      switch (data.type) {
        case 'failed':
        case 'wgpu-device-lost':
          return fail(data.detail || data.reason);
        case 'presentation-barrier':
          if (data.id === barrierId) barrier?.resolve();
          break;
        case 'restore-applied':
          // The core has already moved on if another load was requested.
          if (stats.active && data.epoch === stats.epoch && data.epoch > stats.appliedEpoch) {
            stats.appliedEpoch = data.epoch;
            notifyReset();
          }
          break;
        case 'ready':
          if (data.direct !== direct) return fail('Presentation mode mismatch');
          if (enable) {
            address = enable(data.features, direct) >>> 0;
            if (!address || address + frameBytes > heap.length) return fail('Core rejected renderer');
          }
          clearTimeout(timer);
          for (const thread of pool) thread.addEventListener('message', relay);
          stats.active = true;
          resolve(data.features);
          break;
        case 'presented':
        case 'frame':
          if (!stats.active || direct !== (data.type === 'presented')) return fail('Unexpected presentation mode');
          if (!direct) {
            if (!(data.pixels instanceof ArrayBuffer) || data.pixels.byteLength !== frameBytes)
              return fail('Invalid frame buffer');
            ++stats.readbacks;
          }
          if (data.epoch === stats.epoch && data.serial > serial) {
            if (!direct) heap.set(new Uint8Array(data.pixels), address);
            serial = data.serial;
            ++stats.frames;
            stats.draws = data.draws;
            stats.presents = data.presents;
            stats.missPipe = data.missPipe;
            stats.missBg = data.missBg;
            stats.skipDraw = data.skipDraw;
            if (direct) {
              for (const key of ['dropped', 'byTimer', 'byLate', 'byNoBeginFrame']) stats[key] = data[key];
              observer?.(data.kind, data.at);
            }
          }
          if (!direct) worker.postMessage({type:'recycle', slot:data.slot, pixels:data.pixels}, [data.pixels]);
          break;
      }
    }
    worker.onmessage = ({data}) => {
      try { receive(data); } catch (error) { fail(error.message); }
    };
    try {
      worker.postMessage({type:'init', diagnostics, memory:heap.buffer, canvas}, direct ? [canvas] : []);
    } catch (error) {
      fail(error.message);
    }
  });
  return session;
}
