import { useEffect, useState, type CSSProperties } from 'react';
import type { HubView } from '@/hooks/useGameRoute';

const GAME_RANK = 2;

/**
 * Which way screens come in. In order they're the library, the settings and a
 * game's page: moving forward slides the new one in from the right, moving back,
 * from the left. Switching between the library and the settings (`tabSwitched`)
 * slides only what's under their header.
 */
export function useScreenMotion(gameId: number | undefined, view: HubView) {
    const screen = gameId !== undefined ? `game-${gameId}` : view;
    const rank = gameId !== undefined ? GAME_RANK : view === 'settings' ? 1 : 0;
    const [shown, setShown] = useState({ screen, rank, direction: 1, tabSwitched: false });
    if (screen !== shown.screen) {
        setShown({
            screen, rank,
            direction: rank >= shown.rank ? 1 : -1,
            tabSwitched: rank < GAME_RANK && shown.rank < GAME_RANK,
        });
    }

    // A game's page and the settings open at the top (the library restores its own place).
    useEffect(() => { if (shown.screen !== 'library') window.scrollTo(0, 0); }, [shown.screen]);

    return { enterStyle: { '--enter-x': `${shown.direction * 60}px` } as CSSProperties, tabSwitched: shown.tabSwitched };
}
