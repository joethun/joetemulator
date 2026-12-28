'use client';

import type { ReactNode } from 'react';
import { AchievementsTile } from '@/components/dashboard/AchievementsTile';
import { ContinueTile } from '@/components/dashboard/ContinueTile';
import { RecentTile } from '@/components/dashboard/RecentTile';
import { WeekTile } from '@/components/dashboard/WeekTile';
import type { GameTileHandlers } from '@/components/library/GameCard';
import { useAchievementCatchUp } from '@/hooks/useAchievementCatchUp';
import { progressOf, useProgress } from '@/lib/cheevos/progress';
import { duration, usePlayTime } from '@/lib/library/play-time';
import { playedAgo } from '@/lib/library/recent';
import { useSettings } from '@/lib/settings';
import type { Game } from '@/types';

/** Played less than this, in seconds, how long a game was played isn't worth saying. */
const PLAYED_ENOUGH = 60;

/** How many games are listed after the last one. */
const RECENT_MAX = 4;

/*
 * The grid (.start-grid in globals.css) is 16 cells across on a wide screen, 12
 * on a smaller one, 8 on a tablet and 4 on a phone. The banner takes half of the
 * first two, with the rest beside it. On the others that's under it.
 */
const BANNER = 'col-span-4 row-span-4 md:col-span-8 md:row-span-3 lg:col-span-6 lg:row-span-4 2xl:col-span-8';
const BANNER_ALONE = 'col-span-4 row-span-4 md:col-span-8 md:row-span-3 lg:col-span-12 2xl:col-span-16';

/** All of the space beside the banner, or half of it, side by side. */
const WHOLE = 'col-span-4 md:col-span-8 lg:col-span-6 2xl:col-span-8';
const HALF = 'col-span-4 lg:col-span-3 2xl:col-span-4';

export interface RecentGame { game: Game; at: number }

interface DashboardProps extends GameTileHandlers {
    /** Most recently played first. There's at least one. */
    recent: RecentGame[];
}

/**
 * The top of the library: a banner for the last game played, the names of the
 * ones before it, and how you play (achievements and the last week), each once
 * there's something to say. Only the banner has a game's art. The rest of the
 * page is all boxes, so more of them here would only compete with it.
 */
export function Dashboard({ recent, onPlay, onOpen }: DashboardProps) {
    const { raEnabled } = useSettings();
    const playTime = usePlayTime();
    const allProgress = useProgress();
    const press = { onPlay, onOpen };

    const played = recent.map(r => r.game);
    useAchievementCatchUp(played);
    const progressIn = (g: Game) => {
        const progress = raEnabled ? progressOf(allProgress, g) : undefined;
        return progress?.total ? progress : undefined;
    };

    const [last, ...others] = recent;
    const before = others.slice(0, RECENT_MAX);
    const lastTime = playTime.games[last.game.id] ?? 0;
    const lastProgress = progressIn(last.game);

    const earning = played.find(progressIn);
    const progress = earning && progressIn(earning);

    /** How you play, as functions of the size and place they get. */
    const stats: ((className: string, idx: number) => ReactNode)[] = [];
    if (progress) stats.push((className, idx) => (
        <AchievementsTile key="achievements" progress={progress} idx={idx} className={className} onOpen={() => onOpen(earning, 'achievements')} />
    ));
    if (Object.keys(playTime.days).length) stats.push((className, idx) => <WeekTile key="week" idx={idx} className={className} />);

    // Beside the list they're stacked, as tall as it is together. On a phone, two share a row under it.
    const statSize = !before.length ? `${WHOLE} ${stats.length > 1 ? 'row-span-2' : 'row-span-2 lg:row-span-4'}`
        : stats.length > 1 ? `${HALF} max-md:col-span-2 row-span-2`
        : `${HALF} row-span-2 md:row-span-4`;
    const alone = !before.length && !stats.length;

    return (
        <section aria-label="Dashboard" className="start-screen">
            <div className="start-grid">
                <ContinueTile {...press} game={last.game} detail={`${last.game.genre} · ${playedAgo(last.at)}`} className={alone ? BANNER_ALONE : BANNER}>
                    {lastTime >= PLAYED_ENOUGH && <p className="text-sm leading-snug"><b className="text-xl 2xl:text-2xl font-light">{duration(lastTime)}</b> played</p>}
                    {lastProgress && (
                        <>
                            <p className="text-sm leading-snug"><b className="text-xl 2xl:text-2xl font-light">{lastProgress.unlocked}</b> of {lastProgress.total} achievements</p>
                            <div className="h-1 mt-1.5 bg-current/25"><div className="h-full bg-current" style={{ width: `${(lastProgress.unlocked / lastProgress.total) * 100}%` }} /></div>
                        </>
                    )}
                </ContinueTile>
                {before.length > 0 && <RecentTile {...press} recent={before} idx={1} className={`${stats.length ? HALF : WHOLE} ${before.length > 2 ? 'row-span-3' : 'row-span-2'} md:row-span-4`} />}
                {stats.map((stat, i) => stat(statSize, (before.length ? 2 : 1) + i))}
            </div>
        </section>
    );
}
