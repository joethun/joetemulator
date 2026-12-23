// SPDX-License-Identifier: GPL-2.0-or-later
import {readDiscKeyFromFile} from './devices/aot-cache.js';
import {planDisc} from './devices/aot-recomp.js';

const wiiMagic = 0x5d1c9ea3, gameCubeMagic = 0xc2339f3d;

// Plan the boot executable alone. The apploader has already run and been
// overwritten, and modules are planned from memory once the game links them
// (linked-modules.js), which needs no file table and covers compressed ones.
// A Wii partition starts like a GameCube disc, with its offsets divided by four.
async function bootDisc(read) {
  const header = (await read(0, 0x440)).slice();
  const view = new DataView(header.buffer);
  if (view.getUint32(0x18) === wiiMagic) {
    view.setUint32(0x420, view.getUint32(0x420) * 4);
    view.setUint32(0x1c, gameCubeMagic);
  }
  view.setUint32(0x424, 0);
  view.setUint32(0x428, 0);
  return (offset, length) => offset === 0 && length === header.length ? header :
    offset === 0x2440 ? new Uint8Array(length) : read(offset, length);
}

// Both pinned readers await each range before requesting another. Retain
// the key inputs only for this job so compressed DOL bytes are decoded
// once. Terminating this worker releases the executable data after discovery.
self.onmessage = async ({data:{size}}) => {
  const cache = new Map();
  function fetchRange(offset, length) {
    const key = offset + '/' + length;
    if (!cache.has(key)) {
      cache.set(key, new Promise(resolve => {
        self.onmessage = ({data}) => resolve(data);
        self.postMessage({type:'read', offset, length});
      }));
    }
    return cache.get(key);
  }
  try {
    const read = await bootDisc(fetchRange);
    const disc = {size, slice:(start, end) => ({
      arrayBuffer:async () => (await read(start, end - start)).slice().buffer
    })};
    const discKey = await readDiscKeyFromFile(disc);
    // An executable the planner refuses, for its size mostly, is compiled as it
    // runs instead (hot-code.js).
    const result = discKey ? {discKey, plan:await planDisc(read).catch(() => null)} : undefined;
    self.postMessage({type:'done', result});
  } catch {
    self.postMessage({type:'done'});
  }
};
