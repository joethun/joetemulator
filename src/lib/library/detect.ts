import { IGNORABLE_EXTS } from '@/lib/discs/disc-set';
import { isDreamcastGame, isDreamcastSet } from '@/lib/discs/dreamcast';
import { N3DS_ROM_EXTS } from '@/lib/discs/n3ds';
import { NINTENDO_DISC_EXTS, readNintendoDisc } from '@/lib/discs/nintendo';
import { PS2_DISC_EXTS, readPS2Disc } from '@/lib/discs/ps2';
import { fileExt, isJunkPath } from '@/lib/files/names';
import { readZipDirectory } from '@/lib/files/zip';
import type { PendingFile } from '@/types';

/**
 * File extensions that map unambiguously to a single system, used to skip the
 * system picker when a game is added. Values are `game.core` ids from
 * systems.ts — keep them in sync.
 *
 * Deliberately excludes disc/disk-image extensions shared across systems
 * (iso, bin, cue, chd, img, pbp, …) and Commodore disk formats (d64, prg, tap):
 * those are ambiguous, so they fall through to the picker. GameCube, Wii,
 * PlayStation 2 and Dreamcast games are the exception, as they say what they
 * are. That goes for WiiWare's .wad too, which Doom's levels also come as.
 */
const EXT_TO_CORE: Record<string, string> = {
    // Nintendo
    nes: 'nes', fds: 'nes', unf: 'nes', unif: 'nes',
    gb: 'gb', gbc: 'gbc', gba: 'gba',
    sfc: 'snes', smc: 'snes', swc: 'snes', fig: 'snes',
    vb: 'vb', vboy: 'vb',
    n64: 'n64', z64: 'n64', v64: 'n64',
    nds: 'melonds',
    ...Object.fromEntries([...N3DS_ROM_EXTS].map(ext => [ext, 'n3ds'])),
    // Sega
    sms: 'segaMS',
    gg: 'genesis_plus_gx',
    md: 'segaMD', gen: 'segaMD', smd: 'segaMD',
    '32x': 'sega32x',
    // Sony
    cso: 'psp',
    // Atari
    a26: 'atari2600', a52: 'atari5200', a78: 'atari7800',
    lnx: 'lynx', j64: 'jaguar', jag: 'jaguar',
    // Commodore
    adf: 'amiga',
    // NEC
    pce: 'pce', sgx: 'pce',
    // Other
    ws: 'ws', wsc: 'ws',
    ngp: 'ngp', ngc: 'ngp',
    int: 'intellivision',
    col: 'coleco',
};

/** Detect a system core from a file name's extension, or null if the
 *  extension is unknown or shared across systems. */
const detectCoreFromName = (name: string): string | null =>
    EXT_TO_CORE[fileExt(name)] ?? null;

/** The system all of these files are for, or null when any is unknown or for another one. */
function detectSharedCore(names: string[]): string | null {
    const cores = new Set(names.map(detectCoreFromName));
    return cores.size === 1 ? [...cores][0] : null;
}

/**
 * Detect a system core from the contents of a zip (a zipped cartridge ROM).
 * Returns a core only when every content file (ignoring readme/art extras)
 * resolves to the same system; anything mixed, unknown, or ambiguous (arcade
 * romsets, DOS games, disc images) returns null so the user picks. Only the
 * zip's central directory is read — a few KB regardless of the zip's size.
 */
async function detectCoreFromZip(file: File): Promise<string | null> {
    const entries = (await readZipDirectory(file))?.filter(e => !isJunkPath(e.path));
    if (!entries?.length) return null;

    return detectSharedCore(entries.map(e => e.path).filter(path => !IGNORABLE_EXTS.has(fileExt(path))));
}

/**
 * Detect the system for a pending game, or null if it should go to the picker.
 * Multi-disc sets and loose disc images stay ambiguous on purpose, except
 * GameCube, Wii, PlayStation 2 and Dreamcast discs, which their contents give away; a lone
 * zip is peeked for a zipped cartridge ROM.
 */
export async function detectPendingCore(item: PendingFile): Promise<string | null> {
    // Null for most zipped disc sets, as CD images are ambiguous.
    if (item.zip) {
        const names = item.discs.map(d => d.name);
        return isDreamcastSet(names) ? 'dreamcast' : detectSharedCore(names);
    }
    if (await isDreamcastGame(item.files)) return 'dreamcast';
    if (item.files.every(f => PS2_DISC_EXTS.has(fileExt(f.name)))
        && (await Promise.all(item.files.map(readPS2Disc))).every(d => d)) return 'ps2';
    if (item.files.every(f => NINTENDO_DISC_EXTS.has(fileExt(f.name)))) {
        const systems = new Set((await Promise.all(item.files.map(readNintendoDisc))).map(d => d?.system));
        return systems.size === 1 ? [...systems][0] ?? null : null;
    }
    if (item.files.length !== 1) return null;  // loose multi-disc set — ambiguous
    const file = item.files[0];
    if (fileExt(file.name) === 'zip') return detectCoreFromZip(file);
    return detectCoreFromName(file.name);
}
