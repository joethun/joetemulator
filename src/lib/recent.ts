import { useSyncExternalStore } from 'react';
import { loadJSON, saveJSON, isPosInt, parseNumberRecord } from '@/lib/local-storage';
import { createListeners } from '@/lib/utils';

/** When each game was last started: game id → epoch ms. */
type LastPlayed = Readonly<Record<number, number>>;

const KEY = 'lastPlayed';
const EMPTY: LastPlayed = {};
const { subscribe, emit } = createListeners();
let cache: LastPlayed | null = null;

function read(): LastPlayed {
    cache ??= parseNumberRecord(loadJSON<unknown>(KEY, null), isPosInt);
    return cache;
}

function write(next: LastPlayed) {
    cache = next;
    saveJSON(KEY, next);
    emit();
}

export function markPlayed(gameId: number): void {
    write({ ...read(), [gameId]: Date.now() });
}

export function forgetPlayed(gameId: number): void {
    const rest: Record<number, number> = { ...read() };
    delete rest[gameId];
    write(rest);
}

export function useLastPlayed(): LastPlayed {
    return useSyncExternalStore(subscribe, read, () => EMPTY);
}

const RTF = typeof Intl !== 'undefined' ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }) : null;
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31536e6], ['month', 2592e6], ['week', 6048e5], ['day', 864e5], ['hour', 36e5], ['minute', 6e4],
];

/** "2 hours ago", "yesterday", "just now". */
export function playedAgo(at: number, now = Date.now()): string {
    const diff = at - now;
    for (const [unit, ms] of STEPS) {
        if (Math.abs(diff) >= ms) return RTF ? RTF.format(Math.round(diff / ms), unit) : new Date(at).toLocaleDateString();
    }
    return 'just now';
}
