import { useEffect, useEffectEvent } from 'react';
import { fetchLibraryAchievements } from '@/lib/cheevos/library';
import { loadProgress, progressOf } from '@/lib/cheevos/progress';
import { getCachedHash, loadCredentials } from '@/lib/cheevos/store';
import { getSettings } from '@/lib/settings';
import type { Game } from '@/types';

/** Progress is asked for again when what's known is older than this, for what was unlocked somewhere else. */
const STALE_MS = 24 * 60 * 60 * 1000;
/** How many of the last games played are asked about. */
const ASK_ABOUT = 3;

let asking = false;

/**
 * Catch up on the last few games played. Only those RetroAchievements has
 * identified before: that takes reading the whole game, which isn't worth it for a tile.
 */
async function catchUp(recent: Game[], hardcore: boolean) {
    const progress = loadProgress();
    const stale = recent.filter(g => g.core && getCachedHash(g.core, g.fileName ?? '')).slice(0, ASK_ABOUT).filter(game => {
        const known = progressOf(progress, game);
        return !known || known.hardcore !== hardcore || Date.now() - known.at >= STALE_MS;
    });
    if (asking || !stale.length) return;
    asking = true;
    for (const game of stale) {
        const { kind } = await fetchLibraryAchievements(game, hardcore);
        // The others would get the same answer.
        if (kind === 'logged-out' || kind === 'error') break;
    }
    asking = false;
}

/** Catch up on what was unlocked elsewhere, once each time the dashboard opens. */
export function useAchievementCatchUp(recent: Game[]) {
    const opened = useEffectEvent(() => {
        const { raEnabled, raHardcore } = getSettings();
        if (raEnabled && loadCredentials()) void catchUp(recent, raHardcore);
    });
    useEffect(() => opened(), []);
}
