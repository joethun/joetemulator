// Where Dolphin's games save, inside the persisted saves directory. Unlike other
// cores it names saves after the disc's own ID, not the file that was booted.

import type { NintendoDisc } from '@/lib/nintendo-disc';
import { SAVES_DIR, deleteStored, escapeRegExp, mkdirP, writeFile } from '@/lib/ra/fs';
import type { LibretroModule } from '@/lib/ra/types';
import { fnv1a } from '@/lib/utils';
import { buildZip, openZipEntry, readZipDirectory } from '@/lib/zip';

/** Where Dolphin keeps its own files. */
export const USER_DIR = '/dolphin-user';

/** GameCube memory cards, one file per save: `<region>/Card A/<maker>-<game>-<name>.gci`. */
const CARDS_DIR = `${SAVES_DIR}/GameCube`;
/** The Wii's own storage, where each game saves under `title/00010000/<its code in hex>/`. */
const NAND_DIR = `${SAVES_DIR}/Wii`;

/** What Dolphin calls them in its user folder. */
const FOLDERS = [['GC', CARDS_DIR], ['Wii', NAND_DIR]] as const;

/** Point Dolphin at the saves directory. Call once it's mounted, before boot. */
export function linkSaves(mod: LibretroModule): void {
    mkdirP(mod, USER_DIR);
    for (const [name, dir] of FOLDERS) {
        mkdirP(mod, dir);
        mod.FS.symlink(dir, `${USER_DIR}/${name}`);
    }
}

const toHex = (s: string) => Array.from(s, c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');

/**
 * Matches the paths of what a disc's game saved: its files on the cards, or in
 * its folder on the Wii. That folder also has a part of the disc, in `content`.
 */
function savesOf({ id, system }: NintendoDisc, wiiFolder = '/data/.'): RegExp {
    const game = id.slice(0, 4);
    const maker = id.slice(4, 6);
    return system === 'wii'
        ? new RegExp(`^${NAND_DIR}/title/0001000[04]/${toHex(game)}${wiiFolder}`)
        : new RegExp(`^${CARDS_DIR}/[^/]+/Card [AB]/${escapeRegExp(`${maker}-${game}-`)}[^/]*\\.gci$`);
}

/** Delete what a disc's game saved. Same caveat as deleteSaveFiles. */
export async function deleteDiscSaves(disc: NintendoDisc): Promise<void> {
    await deleteStored(savesOf(disc, '(?:/|$)'));
}

/**
 * What a disc's game has saved, in the running core. Read and written as a zip
 * of its files, where they'd be in Dolphin's user folder: any number of them
 * then make one save, which unpacks into Dolphin on a computer.
 */
export class DiscSaves {
    private readonly ours: RegExp;
    private readonly root: string;

    constructor(private readonly mod: LibretroModule, disc: NintendoDisc) {
        this.ours = savesOf(disc);
        this.root = disc.system === 'wii' ? `${NAND_DIR}/title` : CARDS_DIR;
    }

    /** Changes when the game saves. Goes by the files' dates, as Wii saves can be big. Null without any. */
    stamp(): number | null {
        const files = this.list();
        if (!files.length) return null;
        return fnv1a(new TextEncoder().encode(files.map(path => {
            const { size, mtime } = this.mod.FS.stat(path);
            return `${path}:${size}:${Number(mtime)}`;
        }).join('\n')));
    }

    async read(): Promise<Uint8Array | null> {
        const files = this.list().map(path => ({ path: toUserPath(path), data: this.mod.FS.readFile(path) }));
        return files.length ? new Uint8Array(await buildZip(files).arrayBuffer()) : null;
    }

    /** Replace the game's saves. Only before it boots, as it won't look again. False if they're another game's. */
    async write(zip: Uint8Array): Promise<boolean> {
        const file = new File([zip as Uint8Array<ArrayBuffer>], 'saves.zip');
        const files: Array<[path: string, data: Uint8Array]> = [];
        for (const entry of await readZipDirectory(file) ?? []) {
            const path = fromUserPath(entry.path);
            if (!path || !this.ours.test(path) || path.includes('/../')) continue;
            files.push([path, new Uint8Array(await new Response(await openZipEntry(file, entry)).arrayBuffer())]);
        }
        if (!files.length) return false;
        for (const path of this.list()) this.mod.FS.unlink(path);
        for (const [path, data] of files) writeFile(this.mod, path, data);
        return true;
    }

    private list(dir = this.root): string[] {
        const { FS } = this.mod;
        let names: string[];
        try { names = FS.readdir(dir); } catch { return []; }
        return names.filter(name => name !== '.' && name !== '..').sort().flatMap(name => {
            const path = `${dir}/${name}`;
            if (FS.isDir(FS.stat(path).mode)) return this.list(path);
            return this.ours.test(path) ? [path] : [];
        });
    }
}

function toUserPath(path: string): string {
    const [name, dir] = FOLDERS.find(([, dir]) => path.startsWith(`${dir}/`))!;
    return name + path.slice(dir.length);
}

function fromUserPath(path: string): string | null {
    const folder = FOLDERS.find(([name]) => path.startsWith(`${name}/`));
    return folder ? folder[1] + path.slice(folder[0].length) : null;
}

/** Whether a zip holds saves as DiscSaves has them, going by the paths in it. */
export const isSavesZip = (paths: string[]): boolean => paths.some(path => fromUserPath(path) !== null);

/** A single GameCube save, as Dolphin and save sites have them, made into the zip DiscSaves reads. */
export async function gciToSaves(gci: Uint8Array): Promise<Uint8Array> {
    const HEADER_BYTES = 0x40;
    const BLOCK_BYTES = 0x2000;
    const text = (start: number, end: number) => new TextDecoder('latin1').decode(gci.subarray(start, end)).split('\0')[0];
    const blocks = (gci[0x38] << 8) | gci[0x39];
    if (gci.length !== HEADER_BYTES + blocks * BLOCK_BYTES) throw new Error('not a GameCube save');
    // Cards are kept by region, which the last letter of a game's code tells.
    const region = 'JKW'.includes(text(3, 4)) ? 'JAP' : 'BEN'.includes(text(3, 4)) ? 'USA' : 'EUR';
    const name = `${text(4, 6)}-${text(0, 4)}-${text(8, 40)}`.replace(/[^\w .()-]/g, '_');
    const zip = buildZip([{ path: `GC/${region}/Card A/${name}.gci`, data: gci }]);
    return new Uint8Array(await zip.arrayBuffer());
}
