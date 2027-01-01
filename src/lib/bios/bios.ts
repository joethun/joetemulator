// The BIOSes games need from the machine they were made for. They're the makers' own, so
// the app doesn't come with any: the user imports theirs, which are kept in this browser.

import { readBiosVersion } from '@/lib/bios/ps2';
import { MII_DATA_ID, openMiiData } from '@/lib/discs/n3ds';
import { fileExt } from '@/lib/files/names';
import { looksLikeZip } from '@/lib/files/zip';
import { FLYCAST_SYSTEM_DIR, SYSTEM_DIR, deleteStored } from '@/lib/ra/fs';
import { MII_DATA_PATH } from '@/lib/ra/n3ds/saves';
import { opfsDir, readFile, removeFiles, writeFile } from '@/lib/storage/opfs';
import { SYSTEM_CATEGORIES } from '@/lib/systems';
import { createListeners } from '@/lib/utils';

export interface BiosFile {
    /** The name cores look for it by, and it's kept under. */
    name: string;
    /** Which of its system's files it is. */
    label: string;
    /** What to look for, when that's not the name. */
    hint?: string;
    /** What a good one is, for when a file isn't. */
    expected: string;
    accepts: (file: Blob) => boolean | Promise<boolean>;
    /** What the file itself says it is. */
    describe?: (file: Blob) => Promise<string | null>;
    /** What to call it, when it isn't a BIOS. */
    title?: string;
    /** The part of the file to keep, when that's not all of it. */
    unwrap?: (file: Blob) => Promise<Blob | null>;
    /** The one place the core looks for it, when that's among what it saves. */
    path?: string;
}

/** What decides whether a game needs a BIOS. */
interface BiosGame {
    /** Extension of the file it starts from. */
    ext: string;
    /** Discs in its set; 0 when it's a single one. */
    discs: number;
}

export interface BiosSystem {
    title: string;
    description: string;
    /** The library's systems it's for (`game.core`). */
    cores: string[];
    files: BiosFile[];
    /** The game can't start without one of the files. */
    needed?: (game: BiosGame) => boolean;
    /** It takes every file, rather than any of them. */
    needsAll?: boolean;
    /** Where the cores look for the files, when not in the system directory. */
    dir?: string;
}

/** A dump of a chip, so always of the same size. `others` are sizes it's also found in. */
const dump = (kb: number, ...others: number[]) => ({
    expected: kb < 1024 ? `${kb} KB` : `${kb / 1024} MB`,
    accepts: (file: Blob) => [kb, ...others].some(size => file.size === size * 1024),
});

const romset = {
    expected: 'a .zip file',
    accepts: async (file: Blob) => looksLikeZip(new Uint8Array(await file.slice(0, 4).arrayBuffer())),
};

const always = () => true;
const CD_EXTS = new Set(['cue', 'ccd', 'toc', 'chd', 'iso', 'img']);

/**
 * The systems that can't do without a BIOS, or are much the worse for it. Those whose
 * cores have a good one built in (Game Boy, DS, Lynx…) are left out.
 */
const BIOS_SYSTEMS: readonly BiosSystem[] = [
    {
        title: 'Famicom Disk System', cores: ['nes'],
        description: 'Needed for disk games (.fds).',
        needed: game => game.ext === 'fds',
        files: [{ name: 'disksys.rom', label: 'BIOS', ...dump(8) }],
    },
    {
        title: 'Sega CD', cores: ['segaCD'],
        description: "Needed for every game. The BIOS has to match the game's region.",
        needed: always,
        files: [
            { name: 'bios_CD_U.bin', label: 'USA', ...dump(128) },
            { name: 'bios_CD_E.bin', label: 'Europe', ...dump(128) },
            { name: 'bios_CD_J.bin', label: 'Japan', ...dump(128) },
        ],
    },
    {
        title: 'Saturn', cores: ['segaSaturn'],
        description: 'Games run better with it. Multi-disc games need it.',
        needed: game => game.discs > 1,
        files: [{ name: 'saturn_bios.bin', label: 'BIOS', ...dump(512) }],
    },
    {
        title: 'Dreamcast', cores: ['dreamcast'],
        description: "Most games don't need it, but a few won't start without it.",
        dir: FLYCAST_SYSTEM_DIR,
        files: [
            { name: 'dc_boot.bin', label: 'BIOS', ...dump(2048) },
            { name: 'dc_flash.bin', label: 'Settings', ...dump(128) },
        ],
    },
    {
        // Not `needed` for the one core that can't do without: a game that won't start has no
        // menu to go back to the other core from.
        title: 'PlayStation', cores: ['psx'],
        description: 'Games run better with it. The Mednafen PSX HW core needs it.',
        files: [
            { name: 'scph5501.bin', label: 'USA', ...dump(512) },
            { name: 'scph5502.bin', label: 'Europe', ...dump(512) },
            { name: 'scph5500.bin', label: 'Japan', ...dump(512) },
        ],
    },
    {
        title: 'Nintendo 3DS', cores: ['n3ds'],
        description: 'Mii data.',
        files: [{
            name: 'n3ds-mii-data.app', label: 'Mii data', title: "Nintendo 3DS's Mii data",
            hint: `title ${MII_DATA_ID}`, expected: `the title ${MII_DATA_ID}, decrypted, as a .cia or .app file`,
            accepts: async file => !!await openMiiData(file),
            unwrap: openMiiData, path: MII_DATA_PATH,
        }],
    },
    {
        title: 'PlayStation 2', cores: ['ps2'],
        description: 'Needed for every game.',
        needed: always,
        files: [{
            name: 'ps2-bios.bin', label: 'BIOS', hint: 'a 4 MB .bin file', expected: 'a 4 MB .bin file',
            accepts: async file => !!await readBiosVersion(file),
            describe: async file => {
                const version = await readBiosVersion(file);
                return version && `version ${version}`;
            },
        }],
    },
    {
        title: 'Amiga', cores: ['amiga'],
        description: 'Many games need the Kickstart ROM for their Amiga model.',
        files: [
            { name: 'kick34005.A500', label: 'Amiga 500', ...dump(256, 512) },
            { name: 'kick40068.A1200', label: 'Amiga 1200', ...dump(512) },
            { name: 'kick40060.CD32', label: 'CD32', ...dump(512, 1024) },
            { name: 'kick40060.CD32.ext', label: 'CD32 extended', ...dump(512) },
        ],
    },
    {
        title: 'Arcade', cores: ['arcade', 'mame2003_plus'],
        description: 'Needed for Neo Geo and PolyGame Master games.',
        dir: '',
        files: [
            { name: 'neogeo.zip', label: 'Neo Geo', ...romset },
            { name: 'pgm.zip', label: 'PolyGame Master', ...romset },
        ],
    },
    {
        title: 'TurboGrafx-CD', cores: ['pce'],
        description: 'Needed for CD games.',
        needed: game => CD_EXTS.has(game.ext),
        // Some dumps have a header of half a KB.
        files: [{ name: 'syscard3.pce', label: 'System Card 3', ...dump(256, 256.5) }],
    },
    {
        title: 'PC-FX', cores: ['pcfx'],
        description: 'Needed for every game.',
        needed: always,
        files: [{ name: 'pcfx.rom', label: 'BIOS', ...dump(1024) }],
    },
    {
        title: '3DO', cores: ['opera'],
        description: "Needed for every game. Any 3DO model's BIOS works.",
        needed: always,
        files: [{ name: 'panafz1.bin', label: 'BIOS', ...dump(1024) }],
    },
    {
        title: 'ColecoVision', cores: ['coleco'],
        description: 'Needed for every game.',
        needed: always,
        files: [{ name: 'colecovision.rom', label: 'BIOS', ...dump(8) }],
    },
    {
        title: 'Intellivision', cores: ['intellivision'],
        description: 'Needed for every game. You need both files.',
        needed: always,
        needsAll: true,
        files: [
            { name: 'exec.bin', label: 'Executive', ...dump(8) },
            { name: 'grom.bin', label: 'Graphics', ...dump(2) },
        ],
    },
];

const biosSystem = (core: string) => BIOS_SYSTEMS.find(s => s.cores.includes(core));

/** Those systems by maker, in the system picker's order. */
export const BIOS_CATEGORIES = SYSTEM_CATEGORIES
    // A set, as the picker can have several systems that take the same files.
    .map(({ category, systems }) => ({ category, systems: [...new Set(systems.flatMap(({ core }) => biosSystem(core) ?? []))] }))
    .filter(({ systems }) => systems.length > 0);

/** The names cores know the BIOSes of systems with discs by. */
const DISC_SYSTEM_BIOS = new RegExp(`^(?:${[
    String.raw`(?:bios_cd_[uej]|saturn_bios|sega_101|mpr-17933)\.bin`,
    String.raw`dc_(?:boot|flash|nvmem)\.bin`,
    String.raw`(?:scph-?\d+|psxonpsp660|ps1_rom)\.bin`,
    String.raw`(?:panafz\d+\w*(?:-\w+)*|goldstar|sanyotry)\.bin`,
    String.raw`(?:syscard\du?|gexpress)\.pce`,
    String.raw`pcfx\.rom`,
].join('|')})$`, 'i');

/** Whether a file found among a game's discs is a BIOS, going by its name. */
export const isBiosName = (name: string): boolean => DISC_SYSTEM_BIOS.test(name);

const getDir = opfsDir('bios');
const listeners = createListeners();
export const subscribeBios = listeners.subscribe;

/** The imported files: what each says it is by its name, or null for those that don't say. */
export async function listBios(): Promise<Map<string, string | null>> {
    const dir = await getDir();
    const found = new Map<string, string | null>();
    await Promise.all(BIOS_SYSTEMS.flatMap(s => s.files).map(async ({ name, describe }) => {
        const file = await readFile(dir, name);
        if (file) found.set(name, await describe?.(file) ?? null);
    }));
    return found;
}

/** Use this file from now on. False when it can't be the one it's imported as. */
export async function importBios(bios: BiosFile, file: Blob): Promise<boolean> {
    if (!await bios.accepts(file)) return false;
    await writeFile(await getDir(), bios.name, await bios.unwrap?.(file) ?? file);
    listeners.emit();
    return true;
}

export async function removeBios(bios: BiosFile): Promise<void> {
    await removeFiles(await getDir(), [bios.name]);
    // The copy the core was given stays with its saves otherwise.
    if (bios.path) await deleteStored(new RegExp(`^${bios.path}$`));
    listeners.emit();
}

/** An imported file, and where cores look for it. */
export interface InstalledBios { path: string; file: File }

/**
 * The files to start a system's game with, of those imported. Throws when the game needs
 * one that isn't, saying where to import it.
 */
export async function requireBios(core: string, startFile: string, discs: number): Promise<InstalledBios[]> {
    const system = biosSystem(core);
    if (!system) return [];
    const dir = await getDir();
    const files = await Promise.all(system.files.map(({ name }) => readFile(dir, name)));
    const found = files.filter(f => f !== null);
    const enough = system.needsAll ? found.length === files.length : found.length > 0;
    if (!enough && system.needed?.({ ext: fileExt(startFile), discs })) {
        throw new Error(`This game needs the ${system.title} BIOS. Import it in Settings, under bios.`);
    }
    return found.map(file => ({
        path: system.files.find(f => f.name === file.name)?.path ?? `${system.dir ?? SYSTEM_DIR}/${file.name}`,
        file,
    }));
}
