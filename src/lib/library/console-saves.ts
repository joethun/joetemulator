// What a game saved on a console with storage of its own (GameCube, Wii and 3DS), which files saves by the game's ID.

import { readTitleId } from '@/lib/discs/n3ds';
import { readNintendoDisc } from '@/lib/discs/nintendo';
import { getGameFile } from '@/lib/library/rom-storage';
import { deleteDiscSaves } from '@/lib/ra/dolphin/saves';
import { deleteTitleSaves } from '@/lib/ra/n3ds/saves';
import { isDolphinSystem, isN3DS } from '@/lib/systems';
import type { Game } from '@/types';

/** The ID a game's saves go by, and how to delete them. Null for the other systems. */
async function readConsoleSaves(game: Game): Promise<{ id: string; remove: () => Promise<void> } | null> {
    if (!isDolphinSystem(game.core) && !isN3DS(game.core)) return null;
    const file = await getGameFile(game.id);
    if (!file) return null;
    if (isN3DS(game.core)) {
        const id = await readTitleId(file);
        return id ? { id, remove: () => deleteTitleSaves(id) } : null;
    }
    const disc = await readNintendoDisc(file);
    return disc && { id: disc.id, remove: () => deleteDiscSaves(disc) };
}

/** Delete them, unless another copy of the game in the library uses them. */
export async function deleteConsoleSaves(game: Game, library: Game[]): Promise<void> {
    const saves = await readConsoleSaves(game);
    if (!saves) return;
    const others = await Promise.all(library.filter(g => g.id !== game.id).map(readConsoleSaves));
    if (others.some(o => o?.id === saves.id)) return;
    await saves.remove();
}
