import { useSyncExternalStore } from 'react';
import { loadJSON, saveJSON } from '@/lib/storage/local-storage';
import { createListeners } from '@/lib/utils';

/**
 * A value kept in localStorage under `key`, that components can follow with
 * `use`. It's read when it's first needed; `parse` makes the value of what's
 * stored, which can be anything (null when nothing is).
 */
export function createPersisted<T>(key: string, parse: (stored: unknown) => T) {
    const { subscribe, emit } = createListeners();
    let cache: { value: T } | null = null;

    const get = (): T => (cache ??= { value: parse(loadJSON<unknown>(key, null)) }).value;
    const set = (value: T): void => {
        cache = { value };
        saveJSON(key, value);
        emit();
    };
    return { get, set, use: (): T => useSyncExternalStore(subscribe, get) };
}
