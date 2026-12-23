// SPDX-License-Identifier: GPL-2.0-or-later
// Sole owner of the queue ABI. Input comes from the in-session translator.
// No module or guest address crosses the browser host's public interface.
const word = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const address = n => word(n) && !(n & 3);

export function createRegionQueue(core, quote) {
  let modules = 0, entries = 0, bytes = 0, codeBytes = 0;
  let declined = 0, invalid = 0;
  let last;
  function submit({bytes:code, entries:targets, members, layout}, [ram, l1]) {
    if (!(code instanceof Uint8Array) || !Array.isArray(targets) || !Array.isArray(members) ||
        !layout || !word(layout) || !ram || !l1 || !word(ram) || !word(l1)) return 'invalid';
    let ranges = 0;
    for (const member of members) {
      if (!Array.isArray(member.ranges) || !member.ranges.length ||
          !/^[0-9a-f]{16}$/i.test(member.hash)) return 'invalid';
      ranges += member.ranges.length;
    }
    if (!word(ranges) || !word(code.length)) return 'invalid';
    const size = quote(modules, entries, bytes, code.length, targets.length, ranges, members.length);
    if (!size) {
      return 'declined';
    }
    const words = targets.length + 2 * ranges + 3 * members.length;
    if (size !== code.length + 4 * words || !targets.every(address)) return 'invalid';
    for (const {ranges} of members) {
      for (const span of ranges) {
        if (!Array.isArray(span) || span.length !== 2 ||
            !span.every(address) || span[0] >= span[1]) return 'invalid';
      }
    }
    // One allocation. The word array comes first for alignment. Dolphin
    // copies both arrays before returning and validates code at installation.
    const ptr = core._malloc(size) >>> 0;
    if (!ptr) return 'invalid';
    try {
      const u32 = new Uint32Array(core.HEAPU8.buffer, ptr, words);
      u32.set(targets);
      let next = targets.length;
      let triple = next + 2 * ranges;
      for (const member of members) {
        for (const [start, end] of member.ranges) {
          u32[next++] = start;
          u32[next++] = end;
        }
        u32[triple++] = member.ranges.length;
        u32[triple++] = parseInt(member.hash.slice(8), 16);
        u32[triple++] = parseInt(member.hash.slice(0, 8), 16);
      }
      const body = ptr + words * 4;
      core.HEAPU8.set(code, body);
      core._DolphinWeb_AotQueueRegion(body, code.length, ptr, targets.length,
        ptr + targets.length * 4, ranges, ptr + next * 4, members.length, layout, ram, l1);
      ++modules;
      bytes += size;
      codeBytes += code.length;
      entries += targets.length;
      last = {bytes:size, codeBytes:code.length, entries:targets.length};
      return 'accepted';
    } finally {
      core._free(ptr);
    }
  }
  return {
    // Whether the session's budget takes a region: now, and with nothing else in it.
    fits:({bytes:code, entries:targets, members}, alone = false) => quote(...alone ? [0, 0, 0] : [modules, entries, bytes],
      code.length, targets.length, members.reduce((n, {ranges}) => n + ranges.length, 0), members.length) > 0,
    push(region, bases) {
      const result = submit(region, bases);
      if (result === 'invalid') ++invalid;
      if (result === 'declined') ++declined;
      return result === 'accepted';
    },
    // Leaves a region out without asking.
    decline() { ++declined; },
    // What the region just accepted takes from the session's budget.
    charge:() => last,
    // Gives that back once the game has rewritten the region's code, when the CPU
    // lets go of it too, or the region was given up for others.
    release(charge) {
      --modules;
      bytes -= charge.bytes;
      codeBytes -= charge.codeBytes;
      entries -= charge.entries;
    },
    snapshot:() => ({modules, entries, bytes, codeBytes, declined, invalid})
  };
}
