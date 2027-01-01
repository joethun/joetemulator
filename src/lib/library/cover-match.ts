import { readDreamcastTrack } from '@/lib/discs/dreamcast';
import { readNintendoDisc } from '@/lib/discs/nintendo';
import { readPS2Disc } from '@/lib/discs/ps2';
import { crc32 } from '@/lib/files/crc32';
import { stripExt } from '@/lib/files/names';
import { extractRomFromZip } from '@/lib/files/rom-archive';
import { datSystem, getSystemNameByCore, hasBigDiscs, isDreamcast, isN3DS, isPS2 } from '@/lib/systems';
import { normalizeTitle } from '@/lib/titles';
import { oncePerKey } from '@/lib/utils';

/** What a big disc's DAT lists it by: a PlayStation 2 or Dreamcast game's serial, or the first
 *  four characters of a GameCube or Wii game's code, which WiiWare has too. */
const readDiscKey = async (disc: File, core: string): Promise<string | null | undefined> => {
    if (isPS2(core)) return (await readPS2Disc(disc))?.serial;
    if (isDreamcast(core)) return (await readDreamcastTrack(disc))?.serial;
    // The 3DS's DAT only has hashes, of encrypted copies, which the core can't play.
    if (isN3DS(core)) return null;
    return (await readNintendoDisc(disc))?.id.slice(0, 4).toLowerCase();
};

/** Bytes a dump may carry in front of the ROM itself, which the databases don't hash. */
const HEADER_BYTES: Record<string, number> = { SNES: 512, NES: 16 };

function computeRomCrc(data: Uint8Array, system: string): string {
    const header = HEADER_BYTES[system];
    const rom = header && data.length % 1024 === header ? data.subarray(header) : data;
    return crc32(rom).toString(16).padStart(8, '0');
}

// CRC matching is skipped for roms larger than this.
const MAX_CRC_BYTES = 516 * 1024 * 1024;

async function sha1Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
    try {
        return toHex(await crypto.subtle.digest('SHA-1', bytes));
    } catch (e) {
        console.warn('SHA-1 hash failed (proceeding without it):', e);
        return null;
    }
}

/** PlayStation-family disc serial (e.g. SLUS-012.34 → slus01234) from the image header. */
function findSerial(bytes: Uint8Array): string | null {
    const head = new TextDecoder('ascii').decode(bytes.subarray(0, 512 * 1024)).replace(/\0/g, ' ');
    const m = head.match(/[ST][LCB][UEPKA][SPMEJ][-_]?\d{3}\.?\d{2}/i);
    return m ? m[0].replace(/[-_.]/g, '').toLowerCase() : null;
}

const toHex = (buf: ArrayBuffer) =>
    Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');

type Dat = Record<string, string>;

/** A system's list of games: a hash or serial of each -> its title. Fetched once per page load. */
const fetchDat = oncePerKey(async (dat: string): Promise<Dat> => {
    const res = await fetch(`/dats/${dat}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
});

/** Start fetching a system's list now, so it's there by the time a game of that system needs its cover. */
export function prewarmDat(core: string): void {
    fetchDat(datSystem(getSystemNameByCore(core))).catch(() => { /* retried when it's needed */ });
}

// Region preference order for name-based fallback
const REGION_PRIORITY = ['(USA)', '(USA, Europe)', '(World)', '(Europe)', '(En)'];

// Strip parenthesized region/version tags, e.g. "Game (USA) (Rev 1)" -> "Game"
const stripParenTags = (s: string) => s.replace(/\s*\([^)]*\)/g, '').trim();

const regionRank = (title: string): number => {
    const i = REGION_PRIORITY.findIndex(r => title.includes(r));
    return i === -1 ? REGION_PRIORITY.length : i;
};

const nameIndexes = new WeakMap<Dat, Map<string, string>>();

/** Full title -> its DAT entry, and bare title -> the best region's one. Made once per DAT, as there can be many games to look up. */
function nameIndex(datMap: Dat): Map<string, string> {
    const known = nameIndexes.get(datMap);
    if (known) return known;

    const index = new Map<string, string>();
    // The 3DS's DAT also lists copies as installed on the console, which have no covers.
    const titles = Object.values(datMap).filter(title => !title.includes('CIA)'));
    for (const title of titles) {
        // Strip region/version tags to get the bare title for comparison
        const bare = normalizeTitle(stripParenTags(title));
        const best = index.get(bare);
        if (best === undefined || regionRank(title) < regionRank(best)) index.set(bare, title);
    }
    for (const title of titles) {
        const full = normalizeTitle(title);
        if (!index.has(full)) index.set(full, title);
    }
    nameIndexes.set(datMap, index);
    return index;
}

/** The entry a file is named after: that very one, else the best region's of the same game. */
function findByName(fileName: string, datMap: Dat): string | null {
    const index = nameIndex(datMap);
    const title = stripExt(fileName);
    return index.get(normalizeTitle(title)) ?? index.get(normalizeTitle(stripParenTags(title))) ?? null;
}

/**
 * Box-art URL for a rom, matched against the system's DAT by CRC, then SHA-1,
 * then disc serial, then `fileName`'s bare title. Each hash is computed only
 * if the previous lookup missed.
 */
export async function calculateAutoCoverArt(rom: File, fileName: string, core: string): Promise<string | null> {
    const systemName = getSystemNameByCore(core);
    const lrSys = datSystem(systemName);

    // Some systems have no DAT. Nothing can match then, so don't read the rom,
    // which may be a disc image of hundreds of MB.
    const datMap = await fetchDat(lrSys).catch(() => null);
    if (!datMap) return null;

    try {
        // Too big to hash, but they say which game they are.
        if (hasBigDiscs(core)) {
            const key = await readDiscKey(rom, core);
            const name = (key && datMap[key]) || findByName(fileName, datMap);
            return name ? libretroCoverUrl(lrSys, name) : null;
        }

        const bytes = (await extractRomFromZip(rom))?.bytes ?? new Uint8Array(await rom.arrayBuffer());

        const lookup = async (): Promise<string | null> => {
            if (bytes.byteLength <= MAX_CRC_BYTES) {
                const hit = datMap[computeRomCrc(bytes, systemName)];
                if (hit) return hit;
            }
            const sha1 = await sha1Hex(bytes);
            if (sha1 && datMap[sha1]) return datMap[sha1];
            const serial = findSerial(bytes);
            if (serial && datMap[serial]) return datMap[serial];
            return findByName(fileName, datMap);
        };

        const hashName = await lookup();
        return hashName ? libretroCoverUrl(lrSys, hashName) : null;
    } catch {
        return null;
    }
}

export const COVER_BASE_URL = 'https://raw.githubusercontent.com/libretro-thumbnails/';

/**
 * Box-art URL in libretro's thumbnail repos on GitHub.
 * Libretro thumbnail filenames replace `&*\/:`<>?\|"` with `_`.
 */
function libretroCoverUrl(lrSys: string, name: string): string {
    const repo = encodeURIComponent(lrSys.replace(/ /g, '_'));
    const file = encodeURIComponent(name.replace(/[&*/:`<>?\\|"]/g, '_'));
    return `${COVER_BASE_URL}${repo}/master/Named_Boxarts/${file}.png`;
}
