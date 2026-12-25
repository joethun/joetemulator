import { useState, useEffect, useCallback } from 'react';
import { Game } from '@/types';
import { deleteGameFile, getGameFile, migrateLegacyRoms } from '@/lib/rom-storage';
import { COVER_BASE_URL } from '@/lib/files';
import { isN3DS, readTitleId } from '@/lib/n3ds-rom';
import { isDolphinSystem, readNintendoDisc } from '@/lib/nintendo-disc';
import { deletePipelines } from '@/lib/ra/pcsx2-pipelines';
import { deleteAllStates } from '@/lib/savestates';
import { deleteDiscSaves } from '@/lib/ra/dolphin-saves';
import { deleteSaveFiles } from '@/lib/ra/fs';
import { deleteTitleSaves } from '@/lib/ra/n3ds-saves';
import { deleteCustomCover, findCover, isCustomCoverRef, migrateDataUrlCover } from '@/lib/cover-storage';
import { getSystemNameByCore } from '@/lib/constants';
import { autoCoverPatch, cleanTitle, gameSaveName, hasCustomCover } from '@/lib/utils';
import { loadJSON, saveJSON } from '@/lib/local-storage';

const GAMES_KEY = 'games';

const logFailure = (what: string, p: Promise<unknown>) =>
    p.catch(e => console.error(`Failed to delete ${what}:`, e));

const persist = (games: Game[]) => {
    try { localStorage.setItem(GAMES_KEY, JSON.stringify(games)); }
    catch (e) { console.error('Failed to persist games:', e); }
};

// why: next/image throws (crashing the page) on hosts missing from next.config's remotePatterns,
// so drop saved remote cover URLs that aren't on the mirror; refreshAutoCovers re-derives them.
const dropOffMirrorCover = (url: string | undefined) =>
    url && /^https?:/.test(url) && !url.startsWith(COVER_BASE_URL) ? undefined : url;

const COVER_RECOVERY_KEY = 'coverRecoveryVersion';
const COVER_RECOVERY_VERSION = 1;

/**
 * One-time pass: re-derive auto covers that are missing (cover load failures used to erase
 * them) or don't point at the GitHub thumbnail mirror. User-uploaded covers are kept.
 */
async function refreshAutoCovers(games: Game[], update: (id: number, updates: Partial<Game>) => void) {
    if (loadJSON(COVER_RECOVERY_KEY, 0) >= COVER_RECOVERY_VERSION || !navigator.onLine) return;
    for (const g of games) {
        if (g.autoCoverArt?.startsWith(COVER_BASE_URL)) continue;
        const cover = await findCover(g).catch(() => null);
        if (cover) update(g.id, autoCoverPatch(g, cover));
    }
    saveJSON(COVER_RECOVERY_KEY, COVER_RECOVERY_VERSION);
}

/** For a system whose games save under an ID of their own: a game's, and how to delete what it saved. */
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

/** Delete what a GameCube, Wii or 3DS game saved, unless another copy of it in the library uses it. */
async function deleteConsoleSaves(game: Game, library: Game[]): Promise<void> {
    const saves = await readConsoleSaves(game);
    if (!saves) return;
    const others = await Promise.all(library.filter(g => g.id !== game.id).map(readConsoleSaves));
    if (others.some(o => o?.id === saves.id)) return;
    await saves.remove();
}

export function useGameLibrary() {
    const [games, setGames] = useState<Game[]>([]);

    const mutate = useCallback((fn: (g: Game[]) => Game[]) =>
        setGames(prev => { const next = fn(prev); persist(next); return next; }), []);
    const patch = useCallback((id: number, updates: Partial<Game>) =>
        mutate(g => g.map(x => x.id === id ? { ...x, ...updates } : x)), [mutate]);

    useEffect(() => {
        (async () => {
            try {
                const parsed = loadJSON<Array<Game & { fileData?: string; filePath?: string }> | null>(GAMES_KEY, null);
                if (!parsed) return;
                await migrateLegacyRoms(parsed);
                const cleaned: Game[] = await Promise.all(parsed.map(async g => ({
                    ...g,
                    coverArt: dropOffMirrorCover(await migrateDataUrlCover(g.id, g.coverArt)),
                    autoCoverArt: dropOffMirrorCover(g.autoCoverArt),
                    fileData: undefined,
                    filePath: undefined,
                    // Saves are filed under the title of a game with no file name, so that has to outlast the cleaning.
                    fileName: g.fileName || g.filePath || g.title,
                    title: cleanTitle(g.title),
                    genre: g.genre === 'ROM' && g.core ? getSystemNameByCore(g.core) : g.genre,
                    coverArtFit: g.coverArt && !g.coverArtFit ? 'cover' as const : g.coverArtFit,
                    coverLoading: undefined,
                })));
                setGames(cleaned);
                persist(cleaned);
                await refreshAutoCovers(cleaned, patch);
            } catch (e) { console.error('Failed to load games:', e); }
        })();
    }, [patch]);

    return {
        games,
        addGame: (game: Game) => mutate(g => [...g, game]),
        updateGame: (id: number, updates: Partial<Game>) => {
            // A custom cover's file lives only as long as the record points at it.
            if ('coverArt' in updates && !isCustomCoverRef(updates.coverArt)
                && isCustomCoverRef(games.find(x => x.id === id)?.coverArt)) {
                void logFailure('cover', deleteCustomCover(id));
            }
            patch(id, updates);
        },
        /** Run a game on another system from now on. Covers are matched per system, so the
         *  automatic one is looked up again. One the user uploaded stays in front of it. */
        changeSystem: async (game: Game, core: string) => {
            const system = { core, genre: getSystemNameByCore(core) };
            const clearedCover = hasCustomCover(game) ? {} : { coverArt: undefined, coverArtFit: undefined, coverLoading: true };
            patch(game.id, { ...system, autoCoverArt: undefined, ...clearedCover });
            const cover = await findCover({ ...game, ...system }).catch(() => null);
            patch(game.id, { coverLoading: false, ...(cover && autoCoverPatch(game, cover)) });
        },
        /** Remove a game with everything stored for it: ROM, custom cover,
         *  save states and in-game saves. */
        deleteGame: async (game: Game) => {
            const name = gameSaveName(game);
            // First, while the disc is still there to say which saves are its own.
            await logFailure('console saves', deleteConsoleSaves(game, games));
            await Promise.all([
                logFailure('game file', deleteGameFile(game.id)),
                logFailure('cover', deleteCustomCover(game.id)),
                name && logFailure('save states', deleteAllStates(name)),
                name && logFailure('in-game saves', deleteSaveFiles(name)),
                name && logFailure('GPU pipelines', deletePipelines(name)),
            ]);
            mutate(g => g.filter(x => x.id !== game.id));
        },
    };
}
