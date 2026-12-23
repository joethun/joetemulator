// Tells what a PlayStation 2 BIOS is. Where it's imported and kept is in bios.ts.

/** A dump of the BIOS chip is never bigger. */
const MAX_BYTES = 4 * 1024 * 1024;

/** The version in the dump's own file table, e.g. "2.30 USA"; null when it isn't a PS2 BIOS. */
export async function readBiosVersion(file: Blob): Promise<string | null> {
    if (file.size > MAX_BYTES) return null;
    const rom = new Uint8Array(await file.arrayBuffer());
    const text = new TextDecoder('latin1').decode(rom);
    // The table starts at its RESET entry: 10 bytes of name, then sizes. Files follow in order.
    let entry = text.indexOf('RESET\0\0\0\0\0');
    if (entry < 0) return null;
    const view = new DataView(rom.buffer);
    let offset = 0;
    for (; entry + 16 <= rom.length && rom[entry]; entry += 16) {
        if (text.startsWith('ROMVER\0', entry)) {
            const [, major, minor, region] = /^(\d\d)(\d\d)(.)/.exec(text.slice(offset, offset + 5)) ?? [];
            if (!major) return null;
            const place = { A: 'USA', E: 'Europe', J: 'Japan', H: 'Asia', C: 'China' }[region];
            return [`${Number(major)}.${minor}`, place].filter(Boolean).join(' ');
        }
        offset += (view.getUint32(entry + 12, true) + 15) & ~15;
    }
    return null;
}
