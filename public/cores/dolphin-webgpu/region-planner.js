// SPDX-License-Identifier: GPL-2.0-or-later
import {readDiscKeyFromFile} from './devices/aot-cache.js';
import {planDisc} from './devices/aot-recomp.js';

// Both pinned readers await each range before requesting another. Retain
// the key inputs only for this job so compressed DOL/FST bytes are decoded
// once. Terminating this worker releases the executable data after discovery.
self.onmessage = async ({data:{size}}) => {
  const cache = new Map();
  function read(offset, length) {
    const key = offset + '/' + length;
    if (!cache.has(key)) {
      cache.set(key, new Promise(resolve => {
        self.onmessage = ({data}) => resolve(data);
        self.postMessage({type:'read', offset, length});
      }));
    }
    return cache.get(key);
  }
  const disc = {size, slice:(start, end) => ({
    arrayBuffer:async () => (await read(start, end - start)).buffer
  })};
  try {
    const discKey = await readDiscKeyFromFile(disc);
    const result = discKey ? {discKey, plan:await planDisc(read)} : undefined;
    self.postMessage({type:'done', result});
  } catch {
    self.postMessage({type:'done'});
  }
};
