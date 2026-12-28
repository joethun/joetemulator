import { isIndex, parseNumberRecord } from '@/lib/storage/local-storage';
import { createPersisted } from '@/lib/storage/persisted';
import { omit } from '@/lib/utils';

/** When each game was last started: game id → epoch ms. */
type LastPlayed = Readonly<Record<number, number>>;

const lastPlayed = createPersisted<LastPlayed>('lastPlayed', stored => parseNumberRecord(stored, isIndex));
export const useLastPlayed = lastPlayed.use;

export const markPlayed = (gameId: number): void => lastPlayed.set({ ...lastPlayed.get(), [gameId]: Date.now() });

export const forgetPlayed = (gameId: number): void => lastPlayed.set(omit(lastPlayed.get(), gameId));

const RTF = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31536e6], ['month', 2592e6], ['week', 6048e5], ['day', 864e5], ['hour', 36e5], ['minute', 6e4],
];

/** "2 hours ago", "yesterday", "just now". */
export function playedAgo(at: number, now = Date.now()): string {
    const diff = at - now;
    for (const [unit, ms] of STEPS) {
        if (Math.abs(diff) >= ms) return RTF.format(Math.round(diff / ms), unit);
    }
    return 'just now';
}
