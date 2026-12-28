import { deleteConsoleSaves } from '@/lib/library/console-saves';
import { COVER_BASE_URL } from '@/lib/library/cover-match';
import {
    ART_FIELDS, ART_SIDES, deleteCustomArt, findCover, isCustomArtRef, saveCustomArt, storeDataUrlCover, type ArtSide,
} from '@/lib/library/custom-art';
import { autoCoverPatch, gameSaveName, hasCustomCover } from '@/lib/library/game';
import { forgetPlayTime } from '@/lib/library/play-time';
import { forgetPlayed } from '@/lib/library/recent';
import { deleteGameFile, saveGameFile } from '@/lib/library/rom-storage';
import { deleteSaveFiles } from '@/lib/ra/fs';
import { deletePipelines } from '@/lib/ra/pcsx2/pipelines';
import { deleteAllStates } from '@/lib/saves/store';
import { loadJSON, saveJSON } from '@/lib/storage/local-storage';
import { createPersisted } from '@/lib/storage/persisted';
import { getSystemNameByCore } from '@/lib/systems';
import { cleanTitle } from '@/lib/titles';
import { once } from '@/lib/utils';
import type { Game } from '@/types';

/** A game as any version of the app has stored one. */
type StoredGame = Game & { filePath?: string; fileData?: string };

// why: next/image throws (crashing the page) on hosts missing from next.config's remotePatterns,
// so drop saved remote cover URLs that aren't on the mirror; recoverAutoCovers re-derives them.
const dropOffMirrorCover = (url: string | undefined) =>
    url && /^https?:/.test(url) && !url.startsWith(COVER_BASE_URL) ? undefined : url;

const readGame = ({ filePath, ...game }: StoredGame): StoredGame => ({
    ...game,
    coverArt: dropOffMirrorCover(game.coverArt),
    autoCoverArt: dropOffMirrorCover(game.autoCoverArt),
    // Saves are filed under the title of a game with no file name, so that has to outlast the cleaning.
    fileName: game.fileName || filePath || game.title,
    title: cleanTitle(game.title),
    genre: game.genre === 'ROM' && game.core ? getSystemNameByCore(game.core) : game.genre,
    coverArtFit: game.coverArt && !game.coverArtFit ? 'cover' : game.coverArtFit,
    // Whatever was looking for it is gone.
    coverLoading: undefined,
});

const library = createPersisted<StoredGame[]>('games', stored => (Array.isArray(stored) ? stored.map(readGame) : []));

export const useGames = (): Game[] => library.use();
export const getGames = (): Game[] => library.get();

const patch = (id: number, change: Partial<StoredGame>): void =>
    library.set(library.get().map(game => (game.id === id ? { ...game, ...change } : game)));

export const addGame = (game: Game): void => library.set([...library.get(), game]);

/** Run a game on another system from now on. Covers are matched per system, so the
 *  automatic one is looked up again. One the user uploaded stays in front of it. */
export async function changeSystem(game: Game, core: string): Promise<void> {
    const system = { core, genre: getSystemNameByCore(core) };
    const clearedCover = hasCustomCover(game) ? {} : { coverArt: undefined, coverArtFit: undefined, coverLoading: true };
    patch(game.id, { ...system, autoCoverArt: undefined, ...clearedCover });
    const cover = await findCover({ ...game, ...system }).catch(() => null);
    patch(game.id, { coverLoading: false, ...(cover && autoCoverPatch(game, cover)) });
}

/** Put the user's own image on a side of a game's box. */
export async function uploadArt(game: Game, side: ArtSide, image: File): Promise<void> {
    patch(game.id, { [ART_FIELDS[side]]: await saveCustomArt(side, game.id, image) });
}

/** Back to how that side was without the user's image: the one found for it, if there is one. */
export function resetArt(game: Game, side: ArtSide): void {
    const field = ART_FIELDS[side];
    // It lives only as long as the record points at it.
    if (isCustomArtRef(game[field])) void logFailure(side, deleteCustomArt(side, game.id));
    patch(game.id, { [field]: side === 'cover' ? game.autoCoverArt : undefined });
}

const logFailure = (what: string, deletion: Promise<unknown>) =>
    deletion.catch(e => console.error(`Failed to delete ${what}:`, e));

/** Remove a game with everything stored for it: ROM, the user's images, save states and in-game saves. */
export async function deleteGame(game: Game): Promise<void> {
    const name = gameSaveName(game);
    // First, while the disc is still there to say which saves are its own.
    await logFailure('console saves', deleteConsoleSaves(game, getGames()));
    await Promise.all([
        logFailure('game file', deleteGameFile(game.id)),
        ...ART_SIDES.map(side => logFailure(side, deleteCustomArt(side, game.id))),
        name && logFailure('save states', deleteAllStates(name)),
        name && logFailure('in-game saves', deleteSaveFiles(name)),
        name && logFailure('GPU pipelines', deletePipelines(name)),
    ]);
    library.set(library.get().filter(g => g.id !== game.id));
    forgetPlayed(game.id);
    forgetPlayTime(game.id);
}

// ─── Upkeep ──────────────────────────────────────────────────────────────────

/** Move what older versions kept in the record itself, as data URLs, to files. What fails stays for the next time. */
async function moveDataToFiles(game: StoredGame): Promise<void> {
    if (game.fileData) {
        await saveGameFile(game.id, await (await fetch(game.fileData)).blob());
        patch(game.id, { fileData: undefined });
    }
    if (game.coverArt?.startsWith('data:')) patch(game.id, { coverArt: await storeDataUrlCover(game.id, game.coverArt) });
}

const COVER_RECOVERY_KEY = 'coverRecoveryVersion';
const COVER_RECOVERY_VERSION = 1;

/**
 * One-time pass: re-derive auto covers that are missing (cover load failures used to erase
 * them) or don't point at the GitHub thumbnail mirror. User-uploaded covers are kept.
 */
async function recoverAutoCovers(): Promise<void> {
    if (loadJSON(COVER_RECOVERY_KEY, 0) >= COVER_RECOVERY_VERSION || !navigator.onLine) return;
    for (const game of getGames()) {
        if (game.autoCoverArt?.startsWith(COVER_BASE_URL)) continue;
        const cover = await findCover(game).catch(() => null);
        if (cover) patch(game.id, autoCoverPatch(game, cover));
    }
    saveJSON(COVER_RECOVERY_KEY, COVER_RECOVERY_VERSION);
}

/** Bring a library stored by an older version up to date. Once per page load. */
export const upgradeLibrary = once(async (): Promise<void> => {
    for (const game of library.get()) {
        await moveDataToFiles(game).catch(e => console.error(`Migration failed for ${game.title}:`, e));
    }
    if (library.get().length) await recoverAutoCovers();
});
