/** The systems Dolphin runs. */
export type DolphinSystem = 'gamecube' | 'wii';

export const isDolphinSystem = (system: string | undefined): system is DolphinSystem =>
    system === 'gamecube' || system === 'wii';

/** What a disc's header says it is. */
export interface NintendoDisc {
    /** The game's code, its maker's code at the end, e.g. "GALE01". */
    id: string;
    system: DolphinSystem;
}

/** Extensions of the disc images it reads. */
export const NINTENDO_DISC_EXTS = new Set(['iso', 'gcm', 'rvz', 'wia', 'wbfs', 'ciso']);

const WII_MAGIC = 0x5d1c9ea3;           // at 0x18 in the disc's header
const GAMECUBE_MAGIC = 0xc2339f3d;      // at 0x1c
const HEADER_BYTES = 0x20;

const tag = (s: string): number => new DataView(new TextEncoder().encode(s).buffer).getUint32(0);

/** Where each container keeps an uncompressed copy of the disc's header. */
const headerOffset = (magic: number): number => {
    switch (magic) {
        case tag('RVZ\x01'):
        case tag('WIA\x01'): return 0x58;
        case tag('WBFS'):    return 0x200;
        case tag('CISO'):    return 0x8000;
        default:             return 0;      // a plain image
    }
};

/** Identify a GameCube or Wii disc image; null for anything else. Reads only a few bytes. */
export async function readNintendoDisc(image: Blob): Promise<NintendoDisc | null> {
    const at = async (offset: number, length: number) =>
        new DataView(await image.slice(offset, offset + length).arrayBuffer());
    const start = await at(0, 4);
    if (start.byteLength < 4) return null;
    const header = await at(headerOffset(start.getUint32(0)), HEADER_BYTES);
    if (header.byteLength < HEADER_BYTES) return null;
    const system = header.getUint32(0x18) === WII_MAGIC ? 'wii'
        : header.getUint32(0x1c) === GAMECUBE_MAGIC ? 'gamecube' : null;
    return system && { id: new TextDecoder('ascii').decode(new Uint8Array(header.buffer, 0, 6)), system };
}
