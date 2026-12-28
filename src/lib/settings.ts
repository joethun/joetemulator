import { useSyncExternalStore } from 'react';
import { loadJSON, saveJSON } from '@/lib/storage/local-storage';
import { DEFAULT_ACCENT, resolveAccent } from '@/lib/theme';
import { createListeners } from '@/lib/utils';

export interface Settings {
    /** A name from ACCENTS. */
    accent: string;
    boxes3d: boolean;
    saveStatesEnabled: boolean;
    /** Keep a copy of a game's save each time it saves by itself. */
    saveFilesEnabled: boolean;
    autoSaveState: boolean;
    /** In seconds. */
    autoSaveInterval: number;
    autoLoadState: boolean;
    saveOnExit: boolean;
    /** Show an icon for what's saved, and loaded, without being asked to. */
    autoSaveIcon: boolean;
    autoLoadIcon: boolean;
    raEnabled: boolean;
    raHardcore: boolean;
}

const DEFAULTS: Settings = {
    accent: DEFAULT_ACCENT,
    boxes3d: true,
    saveStatesEnabled: true,
    saveFilesEnabled: true,
    autoSaveState: false,
    autoSaveInterval: 300,
    autoLoadState: true,
    saveOnExit: false,
    autoSaveIcon: true,
    autoLoadIcon: true,
    raEnabled: false,
    raHardcore: false,
};

/** Each setting is stored by itself, under its name. The accent is under 'theme', which it was called first. */
const storageKey = (name: string) => (name === 'accent' ? 'theme' : name);

function loadSettings(): Settings {
    const stored = Object.entries(DEFAULTS).map(([name, initial]) => {
        const value = loadJSON<unknown>(storageKey(name), initial);
        return [name, typeof value === typeof initial ? value : initial];
    });
    const settings = Object.fromEntries(stored) as Settings;
    return { ...settings, accent: resolveAccent(settings.accent) };
}

const { subscribe, emit } = createListeners();
let settings: Settings | null = null;

export const getSettings = (): Settings => settings ??= loadSettings();
export const useSettings = (): Settings => useSyncExternalStore(subscribe, getSettings);

export function updateSettings(change: Partial<Settings>): void {
    settings = { ...getSettings(), ...change };
    for (const [name, value] of Object.entries(change)) saveJSON(storageKey(name), value);
    emit();
}
