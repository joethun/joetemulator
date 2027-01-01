import { align64, text, view } from '@/lib/discs/bytes';
import type { DolphinSystem } from '@/lib/systems';

/** What a disc's header says it is, or a WAD's: WiiWare and Virtual Console games, as the Wii Shop had them. */
export interface NintendoDisc {
    /** The game's code, its maker's code at the end, e.g. "GALE01". */
    id: string;
    system: DolphinSystem;
}

/** Extensions of the files it reads. */
export const NINTENDO_DISC_EXTS = new Set(['iso', 'gcm', 'rvz', 'wia', 'wbfs', 'ciso', 'wad']);

const WII_MAGIC = 0x5d1c9ea3;           // at 0x18 in the disc's header
const GAMECUBE_MAGIC = 0xc2339f3d;      // at 0x1c
const HEADER_BYTES = 0x20;              // a WAD's too, which starts with this number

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

const WAD_TYPE = 0x4973;                // "Is", at 0x04
/** What a WAD's title is when it's a game. The others are updates, system software and add-ons for games. */
const CHANNEL = 0x00010001;
/** The title's ID, its type and its maker's code. */
const WAD_TITLE_BYTES = 14;

/** Identify a GameCube or Wii disc image, or a Wii game's WAD; null for anything else. Reads only a few bytes. */
export async function readNintendoDisc(image: Blob): Promise<NintendoDisc | null> {
    const start = await view(image, 0, HEADER_BYTES);
    if (start.byteLength < HEADER_BYTES) return null;
    if (start.getUint32(0) === HEADER_BYTES && start.getUint16(4) === WAD_TYPE) {
        // The certificates and the ticket come before the title's metadata, which has its ID and its maker's code.
        const metadata = align64(HEADER_BYTES) + align64(start.getUint32(0x08)) + align64(start.getUint32(0x10));
        const title = await view(image, metadata + 0x18c, WAD_TITLE_BYTES);
        if (title.byteLength < WAD_TITLE_BYTES || title.getUint32(0) !== CHANNEL) return null;
        return { id: text(title, 4, 4) + text(title, 12, 2), system: 'wii' };
    }
    const offset = headerOffset(start.getUint32(0));
    const header = offset ? await view(image, offset, HEADER_BYTES) : start;
    if (header.byteLength < HEADER_BYTES) return null;
    const system = header.getUint32(0x18) === WII_MAGIC ? 'wii'
        : header.getUint32(0x1c) === GAMECUBE_MAGIC ? 'gamecube' : null;
    return system && { id: text(header, 0, 6), system };
}
