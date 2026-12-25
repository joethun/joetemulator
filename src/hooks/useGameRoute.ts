import { useSyncExternalStore } from 'react';
import { createListeners } from '@/lib/utils';

/** Pivots on a game's page, in order. */
export const GAME_TABS = ['saves', 'achievements', 'details'] as const;
export type GameTab = typeof GAME_TABS[number];

/** Our own changes to the URL, which the browser sends no event for. */
const navigations = createListeners();

const subscribe = (cb: () => void) => {
    window.addEventListener('hashchange', cb);
    const unsubscribe = navigations.subscribe(cb);
    return () => {
        window.removeEventListener('hashchange', cb);
        unsubscribe();
    };
};

const useHash = () => useSyncExternalStore(subscribe, () => window.location.hash, () => '');

/** Go to `hash` ('' for none), in place of the current history entry or as a new one. */
function navigate(hash: string, { push = false, state = history.state as unknown } = {}) {
    const url = hash || window.location.pathname + window.location.search;
    if (push) history.pushState(state, '', url);
    else history.replaceState(state, '', url);
    navigations.emit();
}

/** `value` if it's one of `names`. */
const oneOf = <T extends string>(names: readonly T[], value: string | undefined): T | null =>
    names.find(n => n === value) ?? null;

const PATTERN = /^#game\/(\d+)(?:\/([a-z]+))?$/;

/**
 * The open game page lives in the URL hash (#game/12/saves), so the browser's
 * back button returns to the library and reloading (as exiting a game does)
 * lands back on the same page.
 */
export function useGameRoute() {
    const m = PATTERN.exec(useHash());
    const gameId = m ? Number(m[1]) : null;
    const tab = oneOf(GAME_TABS, m?.[2]);

    const openGame = (id: number, nextTab?: GameTab) => {
        const hash = nextTab ? `#game/${id}/${nextTab}` : `#game/${id}`;
        // Already on this game's page (a press that fired twice): don't stack
        // a second history entry that Back would have to step through.
        if (PATTERN.exec(window.location.hash)?.[1] === String(id)) navigate(hash);
        else navigate(hash, { push: true, state: { fromLibrary: true } });
    };

    /** Swap the pivot without adding a history entry for every tab. */
    const setTab = (id: number, nextTab: GameTab) => navigate(`#game/${id}/${nextTab}`);

    const closeGame = () => {
        // Opened from the library this visit: step back so Forward still works.
        if ((history.state as { fromLibrary?: boolean } | null)?.fromLibrary) history.back();
        else navigate('', { state: null });
    };

    return { gameId, tab, openGame, setTab, closeGame };
}

/** Sections of the settings tab, in order. */
export const SETTINGS_SECTIONS = ['appearance', 'saves', 'bios', 'achievements', 'about'] as const;
export type SettingsSection = typeof SETTINGS_SECTIONS[number];
export type HubView = 'library' | 'settings';

const SETTINGS_PATTERN = /^#settings(?:\/([a-z]+))?$/;

/**
 * The home screen's two tabs, library and settings, also kept in the hash
 * (#settings/saves) so a reload stays put. Switching tabs replaces the
 * history entry rather than adding one, as the game page's pivots do.
 */
export function useHubRoute() {
    const m = SETTINGS_PATTERN.exec(useHash());
    const view: HubView = m ? 'settings' : 'library';
    const section = oneOf(SETTINGS_SECTIONS, m?.[1]) ?? 'appearance';

    return {
        view,
        section,
        showLibrary: () => navigate(''),
        showSettings: (s?: SettingsSection) => navigate(s && s !== 'appearance' ? `#settings/${s}` : '#settings'),
    };
}
