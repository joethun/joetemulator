import { isObject } from '@/lib/storage/local-storage';
import { createPersisted } from '@/lib/storage/persisted';
import { omit } from '@/lib/utils';

/** How long games have been played, in seconds: each one in all, by its id, and all of them each day. */
interface PlayTime {
    readonly games: Readonly<Record<string, number>>;
    /** By the local date, as dayKey writes it. */
    readonly days: Readonly<Record<string, number>>;
}

/** Days further back than this aren't shown anywhere. */
const KEEP_DAYS = 31;

const seconds = (v: unknown): Record<string, number> => (isObject(v)
    ? Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0))
    : {});

const playTime = createPersisted<PlayTime>('playTime', stored =>
    (isObject(stored) ? { games: seconds(stored.games), days: seconds(stored.days) } : { games: {}, days: {} }));
export const usePlayTime = playTime.use;

const pad = (n: number) => String(n).padStart(2, '0');
/** A date as YYYY-MM-DD, where the player is. Sorts as the dates do. */
const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const daysBefore = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n);

export function addPlayTime(gameId: number, time: number): void {
    const { games, days } = playTime.get();
    const now = new Date();
    const today = dayKey(now);
    const oldest = dayKey(daysBefore(now, KEEP_DAYS));
    const plus = (total = 0) => Math.round((total + time) * 10) / 10;
    playTime.set({
        games: { ...games, [gameId]: plus(games[gameId]) },
        days: { ...Object.fromEntries(Object.entries(days).filter(([day]) => day > oldest)), [today]: plus(days[today]) },
    });
}

/** The game is gone. The time spent on it still counts toward its days. */
export function forgetPlayTime(gameId: number): void {
    const { games, days } = playTime.get();
    playTime.set({ games: omit(games, String(gameId)), days });
}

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
