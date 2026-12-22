// SPDX-License-Identifier: GPL-2.0-or-later
import {createWarmer} from './devices/aot-compiler-worker.js';

// On engines that share compiled code across workers this can pay the cost
// of lazy compilation before the first real call. The pinned warmer creates
// scratch imports and stubs. No instance, guest state or memory crosses back.
const warmer = createWarmer();
self.onmessage = ({data}) => {
  try {
    const module = new WebAssembly.Module(data);
    self.postMessage(warmer.warm(module, data).warmed);
  } catch {
    self.postMessage(false);
  }
};
