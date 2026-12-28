// Where Azahar's games save, inside the persisted saves directory: on an SD card
// like the console's, in folders named after each game's title ID.

import { MII_DATA_ID } from '@/lib/discs/n3ds';
import { SAVES_DIR, deleteStored } from '@/lib/ra/fs';
import { SaveFiles } from '@/lib/ra/save-files';
import type { LibretroModule } from '@/lib/ra/types';

/** Azahar's user folder, in the folder RetroArch gives each core. */
const USER_DIR = `${SAVES_DIR}/Azahar/Azahar`;
const NO_ID = '0'.repeat(32);
/** Where the core looks for the console's Mii data, among what comes installed on one. */
export const MII_DATA_PATH = `${USER_DIR}/nand/${NO_ID}/title/${MII_DATA_ID.slice(0, 8)}/${MII_DATA_ID.slice(8)}/content/00000000.app`;
/** Where the console and the card would each have an ID, Azahar has zeros. */
const CARD_DIR = `sdmc/Nintendo 3DS/${NO_ID}/${NO_ID}`;

const titleDir = (titleId: string): string => `${CARD_DIR}/title/${titleId.slice(0, 8)}/${titleId.slice(8)}/data`;

/** What a game has saved, in the running core. */
export class TitleSaves extends SaveFiles {
    constructor(mod: LibretroModule, titleId: string) {
        const root = `${USER_DIR}/${titleDir(titleId)}`;
        super(mod, {
            root,
            ours: new RegExp(`^${root}/.`),
            toZipPath: path => path.slice(USER_DIR.length + 1),
            fromZipPath: path => isSave(path) ? `${USER_DIR}/${path}` : null,
        });
    }
}

const isSave = (path: string): boolean => path.startsWith(`${CARD_DIR}/title/`);

/** Whether a zip holds saves as TitleSaves has them, going by the paths in it. */
export const isTitleSavesZip = (paths: string[]): boolean => paths.some(isSave);

/** Delete what a game saved. Same caveat as deleteSaveFiles. */
export async function deleteTitleSaves(titleId: string): Promise<void> {
    // Data the game shares, for StreetPass say, goes by the part of its ID that's its own.
    const shared = `${CARD_DIR}/extdata/00000000/${titleId.slice(8, 14).padStart(8, '0')}`;
    await deleteStored(new RegExp(`^${USER_DIR}/(?:${titleDir(titleId)}|${shared})(?:/|$)`));
}
