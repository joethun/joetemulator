// Where Dolphin's games save, inside the persisted saves directory. Unlike other
// cores it names saves after the disc's own ID, not the file that was booted.

import type { NintendoDisc } from '@/lib/nintendo-disc';
import { SAVES_DIR, deleteStored, escapeRegExp, mkdirP } from '@/lib/ra/fs';
import type { LibretroModule } from '@/lib/ra/types';

/** Where Dolphin keeps its own files. */
export const USER_DIR = '/dolphin-user';

/** GameCube memory cards, one file per save: `<region>/Card A/<maker>-<game>-<name>.gci`. */
const CARDS_DIR = `${SAVES_DIR}/GameCube`;
/** The Wii's own storage, where each game saves under `title/00010000/<its code in hex>/`. */
const NAND_DIR = `${SAVES_DIR}/Wii`;

/** Point Dolphin at the saves directory. Call once it's mounted, before boot. */
export function linkSaves(mod: LibretroModule): void {
    mkdirP(mod, USER_DIR);
    for (const [name, dir] of [['GC', CARDS_DIR], ['Wii', NAND_DIR]]) {
        mkdirP(mod, dir);
        mod.FS.symlink(dir, `${USER_DIR}/${name}`);
    }
}

const toHex = (s: string) => Array.from(s, c => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');

/** Delete what a disc's game saved. Same caveat as deleteSaveFiles. */
export async function deleteDiscSaves({ id, system }: NintendoDisc): Promise<void> {
    const game = id.slice(0, 4);
    const maker = id.slice(4, 6);
    await deleteStored(system === 'wii'
        ? new RegExp(`^${NAND_DIR}/title/0001000[04]/${toHex(game)}(?:/|$)`)
        : new RegExp(`^${CARDS_DIR}/[^/]+/Card [AB]/${escapeRegExp(`${maker}-${game}-`)}[^/]*\\.gci$`));
}
