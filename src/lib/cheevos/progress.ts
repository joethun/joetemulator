import { useSyncExternalStore } from 'react';
import { isObject, loadJSON, removeKey, saveJSON } from '@/lib/local-storage';
import { RA_BUCKET, type AchievementsSummary, type RAAchievement, type RAAchievementBucket } from '@/lib/cheevos/types';
import { createListeners } from '@/lib/utils';
import type { Game } from '@/types';

/** One achievement, as much as a tile shows of it. */
export type Highlight = Pick<RAAchievement, 'id' | 'title' | 'description' | 'points' | 'badgeUrl'>;

/** How far the player is with a game's achievements, as of the last time that was looked up. A `total` of 0 is a game without any. */
export interface GameProgress extends AchievementsSummary {
    hardcore: boolean;
    /** When that was, in epoch ms. */
    at: number;
    /** The last one unlocked, where that's known: only a play session says when. */
    latest?: Highlight;
    /** The locked one that most players have. */
    next?: Highlight;
}

type Progress = Readonly<Record<string, GameProgress>>;

// Kept so the library can show it without asking RetroAchievements each time.
// Written by play sessions and by games' pages, under the same key as the
// game's hash (store.ts), as a session doesn't know the library's id for it.
const KEY = 'ra_progress_v1';
const EMPTY: Progress = {};
const { subscribe, emit } = createListeners();
let cache: Progress | null = null;

export function loadProgress(): Progress {
    if (!cache) {
        const stored = loadJSON<unknown>(KEY, null);
        cache = isObject(stored) ? stored as Progress : EMPTY;
    }
    return cache;
}

export const progressKey = (system: string, fileName: string): string => `${system}/${fileName}`;
export const progressOf = (all: Progress, game: Game): GameProgress | undefined =>
    all[progressKey(game.core ?? '', game.fileName ?? '')];

const highlight = ({ id, title, description, points, badgeUrl }: RAAchievement): Highlight => ({ id, title, description, points, badgeUrl });

const most = (list: RAAchievement[], by: (a: RAAchievement) => number): RAAchievement | undefined =>
    list.reduce<RAAchievement | undefined>((a, b) => (a && by(a) >= by(b) ? a : b), undefined);

/** Remember how far the player is with a game. */
export function saveProgress(key: string, summary: AchievementsSummary, buckets: RAAchievementBucket[], hardcore: boolean): void {
    const inBucket = (type: number) => buckets.filter(b => b.bucketType === type).flatMap(b => b.achievements);
    const latest = most(inBucket(RA_BUCKET.UNLOCKED).filter(a => a.unlockTime > 0), a => a.unlockTime);
    const next = most(inBucket(RA_BUCKET.LOCKED), a => (hardcore ? a.rarityHardcore : a.rarity) ?? 0);
    const before = loadProgress()[key];
    cache = {
        ...loadProgress(),
        [key]: {
            ...summary, hardcore, at: Date.now(),
            latest: latest ? highlight(latest) : before?.hardcore === hardcore ? before.latest : undefined,
            next: next && highlight(next),
        },
    };
    saveJSON(KEY, cache);
    emit();
}

/** Remember that a game has no achievements, so as not to keep asking. */
export const saveNoProgress = (key: string, hardcore: boolean): void =>
    saveProgress(key, { title: '', badgeUrl: null, unlocked: 0, total: 0, pointsUnlocked: 0, pointsTotal: 0 }, [], hardcore);

/** It was another account's. */
export function clearProgress(): void {
    cache = EMPTY;
    removeKey(KEY);
    emit();
}

export const useProgress = (): Progress => useSyncExternalStore(subscribe, loadProgress, () => EMPTY);
