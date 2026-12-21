// Slice-by-8: row n of the table advances a byte through n more zero bytes, so
// eight input bytes fold in per step. Twice as fast as going byte by byte, which
// shows on disc images of hundreds of MB.
const T = new Uint32Array(8 * 256);
for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    T[i] = c;
}
for (let i = 256; i < T.length; i++) T[i] = (T[i - 256] >>> 8) ^ T[T[i - 256] & 0xff];

/** Standard CRC-32 (the polynomial zip archives and ROM databases use). */
export function crc32(d: Uint8Array): number {
    let c = -1;
    let i = 0;
    for (const end = d.length - 7; i < end; i += 8) {
        c ^= d[i] | d[i + 1] << 8 | d[i + 2] << 16 | d[i + 3] << 24;
        c = T[0x700 + (c & 0xff)] ^ T[0x600 + (c >>> 8 & 0xff)] ^ T[0x500 + (c >>> 16 & 0xff)] ^ T[0x400 + (c >>> 24)]
            ^ T[0x300 + d[i + 4]] ^ T[0x200 + d[i + 5]] ^ T[0x100 + d[i + 6]] ^ T[d[i + 7]];
    }
    for (; i < d.length; i++) c = (c >>> 8) ^ T[(c ^ d[i]) & 0xff];
    return (c ^ -1) >>> 0;
}

/** Bytes a dump may carry in front of the ROM itself, which the databases don't hash. */
const HEADER_BYTES: Record<string, number> = { SNES: 512, NES: 16 };

export function computeRomCrc(data: Uint8Array, system: string): string {
    const header = HEADER_BYTES[system];
    const rom = header && data.length % 1024 === header ? data.subarray(header) : data;
    return crc32(rom).toString(16).padStart(8, '0');
}
