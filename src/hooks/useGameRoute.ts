import { useSyncExternalStore } from 'react';

/** Pivots on a game's page, in order. */
export const GAME_TABS = ['saves', 'achievements', 'details'] as const;
export type GameTab = typeof GAME_TABS[number];

const subscribe = (cb: () => void) => {
    window.addEventListener('hashchange', cb);
    return () => window.removeEventListener('hashchange', cb);
};

const PATTERN = /^#game\/(\d+)(?:\/([a-z]+))?$/;

/**
 * The open game page lives in the URL hash (#game/12/saves), so the browser's
 * back button returns to the library and reloading (as exiting a game does)
 * lands back on the same page.
 */
export function useGameRoute() {
    const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
    const m = PATTERN.exec(hash);
    const gameId = m ? Number(m[1]) : null;
    const tab = (GAME_TABS as readonly string[]).includes(m?.[2] ?? '') ? m![2] as GameTab : null;

    const openGame = (id: number, nextTab?: GameTab) => {
        const url = nextTab ? `#game/${id}/${nextTab}` : `#game/${id}`;
        // Already on this game's page (a press that fired twice): don't stack
        // a second history entry that Back would have to step through.
        if (PATTERN.exec(window.location.hash)?.[1] === String(id)) history.replaceState(history.state, '', url);
        else history.pushState({ fromLibrary: true }, '', url);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    };

    /** Swap the pivot without adding a history entry for every tab. */
    const setTab = (id: number, nextTab: GameTab) => {
        history.replaceState(history.state, '', `#game/${id}/${nextTab}`);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    };

    const closeGame = () => {
        // Opened from the library this visit: step back so Forward still works.
        if (history.length > 1 && (history.state as { fromLibrary?: boolean } | null)?.fromLibrary) {
            history.back();
            return;
        }
        history.replaceState(null, '', window.location.pathname + window.location.search);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    };

    return { gameId, tab, openGame, setTab, closeGame };
}

/** Sections of the settings tab, in order. */
export const SETTINGS_SECTIONS = ['theme', 'saves', 'achievements', 'about'] as const;
export type SettingsSection = typeof SETTINGS_SECTIONS[number];
export type HubView = 'library' | 'settings';

const SETTINGS_PATTERN = /^#settings(?:\/([a-z]+))?$/;

/**
 * The home screen's two tabs, library and settings, also kept in the hash
 * (#settings/saves) so a reload stays put. Switching tabs replaces the
 * history entry rather than adding one, as the game page's pivots do.
 */
export function useHubRoute() {
    const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '');
    const m = SETTINGS_PATTERN.exec(hash);
    const view: HubView = m ? 'settings' : 'library';
    const section = (SETTINGS_SECTIONS as readonly string[]).includes(m?.[1] ?? '') ? m![1] as SettingsSection : 'theme';

    const go = (next: string) => {
        history.replaceState(history.state, '', next || window.location.pathname + window.location.search);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    };

    return {
        view,
        section,
        showLibrary: () => go(''),
        showSettings: (s?: SettingsSection) => go(s && s !== 'theme' ? `#settings/${s}` : '#settings'),
    };
}
