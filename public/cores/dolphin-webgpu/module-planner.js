// SPDX-License-Identifier: GPL-2.0-or-later
import {CONF_ROOT, discover} from './devices/aot-discovery.js';
import {GuestImage} from './devices/aot-image.js';
import {buildPlan, planModule} from './devices/aot-plan.js';
import {touches} from './linked-modules.js';

// The optimizer groups the functions of each plan module into regions, and a
// region is lost when any of its code changes. Keep the functions that other
// modules' comings and goings rewrite away from the rest. `held` lists where
// the code of functions starts that have a region already.
export function planImage({id, segments, entryPoints, external, held}) {
  const image = new GuestImage(segments);
  const roots = entryPoints.filter(address => image.isExec(address))
    .map(addr => ({addr, source:'module-entry', confidence:CONF_ROOT}));
  const module = planModule(discover(image, {entryPoints:roots}),
    {id, kind:'rel', read32:address => image.read32(address)});
  const words = [...external].sort((a, b) => a - b);
  const done = new Set(held);
  const rewritten = module.functions.map(({ranges}) => touches(words, ranges));
  // Only functions with a hash are compiled. Block and edge tables refer to
  // functions by index, so both halves list all of them.
  const half = (id, pick) => ({...module, id, functions:module.functions.map((f, i) =>
    rewritten[i] === pick && !done.has(f.ranges[0]?.[0]) ? f : {...f, hash:null, sha256:null})});
  return buildPlan({modules:[half(id, false), half(id + 0x10000, true)]});
}

if (typeof self !== 'undefined' && typeof window === 'undefined') {
  self.onmessage = ({data}) => {
    let plan = null;
    try {
      plan = planImage(data);
    } catch {
      // Not code the planner understands. The block compiler runs it.
    }
    self.postMessage(plan);
  };
}
