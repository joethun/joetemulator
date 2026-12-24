import { stripExt } from '@/lib/utils';

export const isN3DS = (system: string | undefined): boolean => system === 'n3ds';

/**
 * Extensions only 3DS games have. The core also reads .app, .elf and .axf, but
 * those don't say what system they're for. A `z` is Azahar's own compression.
 */
export const N3DS_ROM_EXTS = new Set(['3ds', 'cci', 'cxi', 'cia', '3dsx', 'zcci', 'zcxi', 'z3dsx']);

/** A game's file, as the core should be given it. */
export interface N3DSRom {
    name: string;
    contents: Blob;
    /** Names the game's saves, 16 hex digits. Null for homebrew and compressed games, which don't say. */
    titleId: string | null;
}

/** What the headers say. */
interface Headers {
    contents: Blob;
    titleId: string | null;
    encrypted: boolean;
    /** A CIA, whose game is somewhere inside it. */
    unwrapped: boolean;
}

/** Offsets and sizes in cartridge images are in these. */
const MEDIA_UNIT = 0x200;
const NCCH_HEADER_BYTES = 0x200;
/** Set in the last byte of the NCCH's flags when nothing in it is encrypted. */
const NO_CRYPTO = 0x4;

const view = async (blob: Blob, offset: number, length: number): Promise<DataView> =>
    new DataView(await blob.slice(offset, offset + length).arrayBuffer());

/** The characters at an offset, or '' past the end. */
const text = (data: DataView, offset: number, length: number): string =>
    data.byteLength < offset + length ? '' : String.fromCharCode(...new Uint8Array(data.buffer, offset, length));

/** Read the header of an NCCH, the container each program is in. */
async function readNCCH(file: Blob, offset: number): Promise<Omit<Headers, 'contents' | 'unwrapped'> | null> {
    const header = await view(file, offset, NCCH_HEADER_BYTES);
    if (text(header, 0x100, 4) !== 'NCCH') return null;
    return {
        titleId: header.getBigUint64(0x118, true).toString(16).padStart(16, '0'),
        encrypted: !(header.getUint8(0x18f) & NO_CRYPTO),
    };
}

const CIA_HEADER_BYTES = 0x2020;
/** How far a title's metadata is past its signature, by the signature's type. */
const SIGNATURE_BYTES: Record<number, number> = { 0x10003: 0x240, 0x10004: 0x140, 0x10005: 0x80 };

/** Find the game in a CIA, the format of what's installed on the console. The core doesn't read those itself. */
async function openCIA(file: Blob): Promise<Headers | null> {
    const header = await view(file, 0, 0x20);
    // Every section starts at a multiple of 64.
    const align = (n: number) => Math.ceil(n / 64) * 64;
    const metadataAt = align(CIA_HEADER_BYTES) + align(header.getUint32(0x08, true)) + align(header.getUint32(0x0c, true));
    const metadataBytes = header.getUint32(0x10, true);
    const metadata = await view(file, metadataAt, metadataBytes);
    if (metadata.byteLength < 4) return null;
    const signature = SIGNATURE_BYTES[metadata.getUint32(0)];
    // The first of the contents, at the end of the metadata, is the game. Others are its manual and such.
    const record = signature + 0x9c4;
    if (!signature || metadata.byteLength < record + 0x10) return null;
    const start = metadataAt + align(metadataBytes);
    const contents = file.slice(start, start + Number(metadata.getBigUint64(record + 0x08)));
    const installEncrypted = (metadata.getUint16(record + 0x06) & 1) !== 0;
    const ncch = installEncrypted ? null : await readNCCH(contents, 0);
    if (!installEncrypted && !ncch) return null;
    return {
        contents,
        unwrapped: true,
        titleId: metadata.getBigUint64(signature + 0x4c).toString(16).padStart(16, '0'),
        encrypted: installEncrypted || ncch!.encrypted,
    };
}

/** Read a game's headers, a few KB at most. Null when it isn't one. */
async function readHeaders(file: Blob): Promise<Headers | null> {
    const start = await view(file, 0, 0x200);
    if (start.byteLength < 0x20) return null;
    const plain = { contents: file, unwrapped: false };
    if (['3DSX', 'Z3DS', '\x7fELF'].includes(text(start, 0, 4))) return { ...plain, titleId: null, encrypted: false };
    if (start.getUint32(0, true) === CIA_HEADER_BYTES) return openCIA(file);
    const cartridge = text(start, 0x100, 4) === 'NCSD';
    const ncch = await readNCCH(file, cartridge ? start.getUint32(0x120, true) * MEDIA_UNIT : 0);
    return ncch && { ...plain, ...ncch };
}

/** The title ID of a game, whether or not it can be played. */
export const readTitleId = async (file: Blob): Promise<string | null> => (await readHeaders(file))?.titleId ?? null;

/** The console's own data for drawing Miis: their faces and hair. */
export const MII_DATA_ID = '0004009b00010202';

/** The Mii data in a file, as the core reads it. Null when it's something else, or encrypted. */
export async function openMiiData(file: Blob): Promise<Blob | null> {
    const headers = await readHeaders(file);
    return headers?.titleId === MII_DATA_ID && !headers.encrypted ? headers.contents : null;
}

/** What the first half of a title ID says it is, for those that need the game they're for. */
const ADD_ONS: Record<string, string> = { '0004000e': 'an update', '0004008c': 'downloadable content' };

/** Get a game ready for the core. Throws when it can't be played, as the core would only show a black screen. */
export async function openN3DSRom(file: File, name: string): Promise<N3DSRom> {
    const rom = await readHeaders(file);
    if (!rom) throw new Error("This isn't a 3DS game. Use a .3ds, .cci, .cxi, .cia or .3dsx file.");
    const addOn = rom.titleId && ADD_ONS[rom.titleId.slice(0, 8)];
    if (addOn) throw new Error(`This file is ${addOn} for a game, not the game itself.`);
    if (rom.titleId === MII_DATA_ID) throw new Error("This is the 3DS's Mii data, not a game. Import it in Settings, under bios.");
    if (rom.encrypted) throw new Error('This game is encrypted, so it can\'t be played. Add a decrypted copy of it instead.');
    return { name: rom.unwrapped ? `${stripExt(name)}.cxi` : name, contents: rom.contents, titleId: rom.titleId };
}
