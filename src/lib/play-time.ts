import { useSyncExternalStore } from 'react';
import { isObject, loadJSON, saveJSON } from '@/lib/local-storage';
import { createListeners } from '@/lib/utils';

/** How long games have been played, in seconds: each one in all, by its id, and all of them each day. */
interface PlayTime {
    readonly games: Readonly<Record<string, number>>;
    /** By the local date, as dayKey writes it. */
    readonly days: Readonly<Record<string, number>>;
}

const KEY = 'playTime';
const EMPTY: PlayTime = { games: {}, days: {} };
/** Days further back than this aren't shown anywhere. */
const KEEP_DAYS = 31;

const { subscribe, emit } = createListeners();
let cache: PlayTime | null = null;

const seconds = (v: unknown): Record<string, number> => (isObject(v)
    ? Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0))
    : {});

function read(): PlayTime {
    if (!cache) {
        const stored = loadJSON<unknown>(KEY, null);
        cache = isObject(stored) ? { games: seconds(stored.games), days: seconds(stored.days) } : EMPTY;
    }
    return cache;
}

function write(next: PlayTime) {
    cache = next;
    saveJSON(KEY, next);
    emit();
}

const pad = (n: number) => String(n).padStart(2, '0');
/** A date as YYYY-MM-DD, where the player is. Sorts as the dates do. */
export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const daysBefore = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);

export function addPlayTime(gameId: number, time: number): void {
    const { games, days } = read();
    const now = new Date();
    const today = dayKey(now);
    const oldest = dayKey(daysBefore(now, KEEP_DAYS));
    const plus = (total = 0) => Math.round((total + time) * 10) / 10;
    write({
        games: { ...games, [gameId]: plus(games[gameId]) },
        days: { ...Object.fromEntries(Object.entries(days).filter(([day]) => day > oldest)), [today]: plus(days[today]) },
    });
}

/** The game is gone. The time spent on it still counts toward its days. */
export function forgetPlayTime(gameId: number): void {
    const { games, days } = read();
    write({ games: Object.fromEntries(Object.entries(games).filter(([id]) => id !== String(gameId))), days });
}

export const usePlayTime = (): PlayTime => useSyncExternalStore(subscribe, read, () => EMPTY);

/** The last `n` days up to `today`, oldest first, with what was played on each. */
export const lastDays = (n: number, { days }: PlayTime, today: Date): { date: Date; time: number }[] =>
    Array.from({ length: n }, (_, i) => daysBefore(today, n - 1 - i)).map(date => ({ date, time: days[dayKey(date)] ?? 0 }));

/** "3h 12m", "45m", "under 1m". */
export function duration(time: number): string {
    const minutes = Math.floor(time / 60);
    if (minutes < 1) return time > 0 ? 'under 1m' : '0m';
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ''}` : `${minutes}m`;
}
