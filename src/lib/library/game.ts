import { stripExt } from '@/lib/files/names';
import type { Game } from '@/types';

/** Canonical base name keying a game's save states / SRAM: the ROM filename
 * without extension, falling back to the title. Must stay in sync across every
 * call site, so derive it here rather than inlining `stripExt(fileName || title)`. */
export const gameSaveName = (game: { fileName?: string; title?: string }): string =>
    stripExt(game.fileName || game.title || '');

/** Every stored file name a game owns: all disc names for a multi-disc game
 * (index 0 is `fileName`), else the single rom file. Duplicate checks key on
 * this, so derive it here rather than inlining the fallback chain. */
export const gameFileNames = (game: { fileName?: string; discNames?: string[] }): string[] =>
    game.discNames ?? (game.fileName ? [game.fileName] : []);

/** The user picked this cover themselves, so an automatic one must not replace it. */
export const hasCustomCover = (game: Game): boolean =>
    !!game.coverArt && game.coverArt !== game.autoCoverArt;

/** The change that gives a game its automatic cover. A custom cover stays in front of it. */
export const autoCoverPatch = (game: Game, cover: string): Partial<Game> => hasCustomCover(game)
    ? { autoCoverArt: cover }
    : { coverArt: cover, autoCoverArt: cover, coverArtFit: game.coverArtFit || 'cover' };
