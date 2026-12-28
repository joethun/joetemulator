import { loadStringRecord, removeKey, setStringRecordEntry } from '@/lib/storage/local-storage';

const STORAGE_PREFIX = 'ra_core_options_v1:';
const DEFAULT_PREFIX = '(Default) ';

export interface CoreOption {
    key: string;
    label: string;
    /** Currently active value. */
    current: string;
    /** Choices, with "(Default) " prefix stripped. */
    choices: string[];
    defaultValue: string;
}

const stripDefault = (s: string): string =>
    s.startsWith(DEFAULT_PREFIX) ? s.slice(DEFAULT_PREFIX.length) : s;

/** What a core's options start with, where it isn't the core's own name. Azahar and Flycast kept those of what they came from. */
const OPTION_PREFIXES: Record<string, string> = { azahar: 'citra', flycast: 'reicast' };

function stripCorePrefix(key: string, libretroName?: string): string {
    const prefix = libretroName && (OPTION_PREFIXES[libretroName] ?? libretroName);
    if (!prefix || !key.startsWith(prefix)) return key;
    const sep = key[prefix.length];
    return sep === '_' || sep === '-' ? key.slice(prefix.length + 1) : key;
}

/**
 * EmulatorJS cores serialise options as one option per line:
 *   `<name>[|<currentValue>]; <choice1>|<choice2>|…`
 * A choice may be prefixed with "(Default) " to mark the libretro default.
 */
export function parseCoreOptions(raw: string, libretroName?: string): CoreOption[] {
    if (!raw) return [];
    const out: CoreOption[] = [];
    for (const rawLine of raw.split('\n')) {
        const line = rawLine.trim();
        if (!line) continue;
        const semi = line.indexOf('; ');
        if (semi < 0) continue;
        const namePart = line.slice(0, semi);
        const optsPart = line.slice(semi + 2);

        const pipe = namePart.indexOf('|');
        const key = pipe >= 0 ? namePart.slice(0, pipe) : namePart;
        const explicitCurrent = pipe >= 0 ? namePart.slice(pipe + 1) : null;

        const rawChoices = optsPart.split('|').filter(Boolean);
        if (rawChoices.length < 2) continue;

        const defaultIdx = rawChoices.findIndex(c => c.startsWith(DEFAULT_PREFIX));
        const choices = rawChoices.map(stripDefault);
        const defaultValue = defaultIdx >= 0 ? choices[defaultIdx] : choices[0];

        out.push({
            key,
            label: stripCorePrefix(key, libretroName),
            current: explicitCurrent ?? defaultValue,
            choices,
            defaultValue,
        });
    }
    return out;
}

/** A setting of an emulator that has no option list of its own, offered as one. */
export interface EmulatorSetting {
    /** Where it is in the emulator's settings file. */
    section: string;
    key: string;
    /** What the emulator takes for each choice. */
    choices: Record<string, string>;
    /** The choice it starts with. */
    initial: string;
}

/** Those settings by option name, and what each is set to. */
export class EmulatorOptions {
    private readonly current: Record<string, string>;

    constructor(private readonly settings: Record<string, EmulatorSetting>) {
        this.current = Object.fromEntries(Object.entries(settings).map(([name, { initial }]) => [name, initial]));
    }

    get(name: string): string | undefined { return this.current[name]; }

    /** Note a choice. Returns the setting it's for, with its new value, or null when there's no such choice. */
    choose(name: string, choice: string): { section: string; key: string; value: string } | null {
        const setting = this.settings[name];
        const value = setting?.choices[choice];
        if (value === undefined) return null;
        this.current[name] = choice;
        return { section: setting.section, key: setting.key, value };
    }

    /** The list, the way EmulatorJS cores give theirs. */
    serialize(): string {
        return Object.entries(this.settings).map(([name, { choices, initial }]) => {
            const list = Object.keys(choices).map(c => c === initial ? DEFAULT_PREFIX + c : c);
            return `${name}|${this.current[name]}; ${list.join('|')}`;
        }).join('\n');
    }
}

const storageKey = (libretroName: string) => `${STORAGE_PREFIX}${libretroName}`;

/**
 * The options the user has set for a core, applied over its own defaults at boot.
 *
 * why: nothing else is forced on, ppsspp_force_lag_sync in particular. It makes
 * PPSSPP's emu thread sleep to track real time, while the browser main thread
 * busy-waits for each frame (Emscripten can't block the main thread). How long
 * it spins depends on the lag-sync clock's phase, which every save state
 * save/load resets, so sessions randomly flip into ~2x main-thread blocking and lag.
 */
export const loadStoredCoreOptions = (libretroName: string): Record<string, string> =>
    loadStringRecord(storageKey(libretroName));

export const saveStoredCoreOption = (libretroName: string, key: string, value: string): void =>
    setStringRecordEntry(storageKey(libretroName), key, value);

export const clearStoredCoreOptions = (libretroName: string): void => removeKey(storageKey(libretroName));
