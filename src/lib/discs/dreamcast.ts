import { fileExt, stripExt } from '@/lib/files/names';

/** What a Dreamcast disc says it is. */
interface DreamcastDisc {
    /** The game's number as our cover lists key it, e.g. "t1216n". */
    serial: string;
    title: string;
}

/** What a disc's first data track starts with: a page on what the disc is, for the console. */
const HARDWARE_ID = 'SEGA SEGAKATANA ';
const PAGE_BYTES = 0x100;
/** Where a track's data starts, in images with just the data of each sector, and in those with all of it. */
const DATA_OFFSETS = [0, 16];

const alphanumeric = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The number on a disc, or in a list, the way we compare them: American discs of Sega's own add an "MK". */
const dreamcastSerial = (number: string): string => alphanumeric(number).replace(/^mk/, '');

/** Identify a Dreamcast disc by one of its tracks. Null for the tracks that don't say, and for anything else. */
export async function readDreamcastTrack(track: Blob): Promise<DreamcastDisc | null> {
    const start = new TextDecoder('latin1').decode(await track.slice(0, PAGE_BYTES + Math.max(...DATA_OFFSETS)).arrayBuffer());
    const at = DATA_OFFSETS.find(offset => start.startsWith(HARDWARE_ID, offset));
    if (at === undefined) return null;
    const field = (from: number, to: number) => start.slice(at + from, at + to).trim();
    return { serial: dreamcastSerial(field(0x40, 0x4a)), title: field(0x80, 0x100) };
}

/** Names that dumps of any game go by. */
const NAMELESS = /^(?:disc|disk|game|gd-?rom|track)?[\s_-]*\d*$/i;

/**
 * Name a .gdi after its game, if it's just called "disc.gdi" as most are. The app goes by
 * that name: to tell whether a game is in the library already, and for what it saves.
 */
export async function nameDiscList(files: File[]): Promise<File[]> {
    const lists = files.filter(f => fileExt(f.name) === 'gdi');
    if (lists.length !== 1 || !NAMELESS.test(stripExt(lists[0].name))) return files;
    const discs = await Promise.all(files.map(readDreamcastTrack));
    // It's in capitals, and may have what can't be in a file's name.
    const title = discs.find(d => d?.title)?.title
        .replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
        .toLowerCase().replace(/(?:^|[\s-])\p{L}/gu, first => first.toUpperCase());
    return title ? files.map(f => f === lists[0] ? new File([f], `${title}.gdi`, { lastModified: f.lastModified }) : f) : files;
}

const CHD_MAGIC = 'MComprHD';
const CHD_VERSION = 5;
/** What the list of tracks is tagged with in a CHD of a GD-ROM. CDs, which other systems have too, use another. */
const GDROM_TAGS = new Set(['CHGD', 'CHGT']);

/** Whether a .chd holds a GD-ROM, which only the Dreamcast took. */
async function isGDROMImage(chd: Blob): Promise<boolean> {
    const HEADER_BYTES = 124;
    const header = new DataView(await chd.slice(0, HEADER_BYTES).arrayBuffer());
    const ascii = (view: DataView, at: number, length: number) => new TextDecoder('ascii').decode(new Uint8Array(view.buffer, at, length));
    if (header.byteLength < HEADER_BYTES || ascii(header, 0, 8) !== CHD_MAGIC || header.getUint32(12) !== CHD_VERSION) return false;
    // A chain of records, each with its tag, its length and where the next one is.
    const RECORD_BYTES = 16;
    for (let at = Number(header.getBigUint64(48)), left = 200; at && left; left--) {
        const record = new DataView(await chd.slice(at, at + RECORD_BYTES).arrayBuffer());
        if (record.byteLength < RECORD_BYTES) return false;
        if (GDROM_TAGS.has(ascii(record, 0, 4))) return true;
        at = Number(record.getBigUint64(8));
    }
    return false;
}

/** Only Dreamcast games come as these. */
const DREAMCAST_EXTS = new Set(['gdi', 'cdi']);

/** Whether these names are of a Dreamcast disc's files. */
export const isDreamcastSet = (names: string[]): boolean => names.some(name => DREAMCAST_EXTS.has(fileExt(name)));

/** Whether these files are of a Dreamcast game. Reads only a few bytes of each. */
export async function isDreamcastGame(files: File[]): Promise<boolean> {
    if (isDreamcastSet(files.map(f => f.name))) return true;
    const signs = await Promise.all(files.map(async file =>
        fileExt(file.name) === 'chd' ? isGDROMImage(file) : !!await readDreamcastTrack(file)));
    return signs.includes(true);
}
