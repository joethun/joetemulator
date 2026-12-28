// SPDX-License-Identifier: GPL-2.0-or-later
// MountDisc owns a metadata volume separate from the emulated DVD drive.
// It exposes logical disc offsets for raw images and RVZ alike. The planner
// gets only bounded byte ranges, never a filesystem path or the Wasm heap.
const chunk = 256 * 1024;
const maxRange = 24 << 20;
const maxTotal = 128 << 20;
const spawnPlanner = () => new Worker(new URL('./region-planner.js', import.meta.url), {type:'module'});

async function readRange(core, offset, length, active) {
  const bytes = new Uint8Array(length);
  let lastYield = performance.now();
  for (let pos = 0; pos < length; pos += chunk) {
    if (!active()) throw Error('Disc planning cancelled');
    const size = Math.min(chunk, length - pos);
    const ptr = core._malloc(size) >>> 0;
    if (!ptr) throw Error('Disc planner buffer unavailable');
    try {
      if (core._ReadDisc(offset + pos, size, ptr) !== size) throw Error('Incomplete volume read');
      bytes.set(core.HEAPU8.subarray(ptr, ptr + size), pos);
    } finally {
      core._free(ptr);
    }
    // Leave the UI and audio callbacks a turn during larger RVZ reads.
    if (pos + size < length && performance.now() - lastYield >= 4) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastYield = performance.now();
    }
  }
  return bytes;
}

export async function planMountedDisc(core, signal, spawn = spawnPlanner, timeoutMs = 120000) {
  signal.throwIfAborted();
  const size = core._GetDataSize();
  if (!Number.isSafeInteger(size) || size < 0x440) return;
  const worker = spawn();
  let closed = false, reading = false, total = 0, timer, abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(Error('Disc planning interrupted'));
      signal.addEventListener('abort', abort, {once:true});
      timer = setTimeout(abort, timeoutMs);
      worker.onerror = worker.onmessageerror = abort;
      worker.onmessage = async ({data}) => {
        if (closed || signal.aborted) return;
        if (reading || !data) return abort();
        if (data.type === 'done') return resolve(data.result);
        const {offset, length} = data;
        if (data.type !== 'read' || !Number.isSafeInteger(offset) || offset < 0 ||
            !Number.isSafeInteger(length) || length < 0 || length > maxRange ||
            offset > size - length || total + length > maxTotal) return abort();
        total += length;
        reading = true;
        try {
          const bytes = await readRange(core, offset, length, () => !closed && !signal.aborted);
          if (!closed && !signal.aborted) worker.postMessage(bytes, [bytes.buffer]);
        } catch (error) {
          reject(error);
        } finally {
          reading = false;
        }
      };
      worker.postMessage({size});
    });
  } finally {
    closed = true;
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}
