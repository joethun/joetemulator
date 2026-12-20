import { useSyncExternalStore } from 'react';
import { loadJSON, saveJSON, isObject } from '@/lib/local-storage';

/** When each game was last started: game id → epoch ms. */
export type LastPlayed = Readonly<Record<number, number>>;

const KEY = 'lastPlayed';
const EMPTY: LastPlayed = {};
const listeners = new Set<() => void>();
let cache: LastPlayed | null = null;

function read(): LastPlayed {
    if (cache) return cache;
    const raw = loadJSON<unknown>(KEY, null);
    const out: Record<number, number> = {};
    if (isObject(raw)) {
        for (const [k, v] of Object.entries(raw)) {
            const id = Number(k);
            if (Number.isFinite(id) && typeof v === 'number') out[id] = v;
        }
    }
    cache = out;
    return cache;
}

function write(next: LastPlayed) {
    cache = next;
    saveJSON(KEY, next);
    listeners.forEach(l => l());
}

export function markPlayed(gameId: number): void {
    write({ ...read(), [gameId]: Date.now() });
}

export function forgetPlayed(gameId: number): void {
    const { [gameId]: _, ...rest } = read();
    void _;
    write(rest);
}

export function useLastPlayed(): LastPlayed {
    return useSyncExternalStore(
        cb => { listeners.add(cb); return () => { listeners.delete(cb); }; },
        read,
        () => EMPTY,
    );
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
