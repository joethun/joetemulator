'use client';

import { memo, useState, type ReactNode } from 'react';
import type { Game } from '@/types';
import type { GameTileHandlers } from '@/components/GameCard';
import { AchievementsTile, useCatchUp } from '@/components/dashboard/AchievementsTile';
import { GameTile } from '@/components/dashboard/GameTile';
import { WeekTile } from '@/components/dashboard/WeekTile';
import { progressOf, useProgress } from '@/lib/cheevos/progress';
import { dayKey, duration, usePlayTime } from '@/lib/play-time';
import { playedAgo } from '@/lib/recent';
import { fnv1a } from '@/lib/utils';

/** Played less than this, in seconds, a game isn't anyone's most played. */
const PLAYED_ENOUGH = 60;

/*
 * The grid (.start-grid in globals.css) is 16 cells across on a wide screen, 12
 * on a smaller one, 8 on a tablet and 4 on a phone. The banner takes half of the
 * first two, with two rows of tiles beside it. On the others those are under it.
 */
const BANNER = 'col-span-4 row-span-4 md:col-span-8 md:row-span-3 lg:col-span-6 lg:row-span-4 2xl:col-span-8';
const BANNER_ALONE = 'col-span-4 row-span-4 md:col-span-8 md:row-span-3 lg:col-span-12 2xl:col-span-16';

/** How many tiles a row has room for, at most. The last waits for a wide enough screen. */
const ROW_MAX = 4;

/** Widths of a row's tiles, so that however many there are, they fill it: 8 cells, or 6 on a smaller screen, or 4 on a phone. */
const ROW: Record<number, string[]> = {
    1: ['col-span-4 md:col-span-8 lg:col-span-6 2xl:col-span-8'],
    2: ['col-span-2 md:col-span-4', 'col-span-2 md:col-span-4 lg:col-span-2 2xl:col-span-4'],
    3: ['col-span-4 lg:col-span-2 2xl:col-span-4', 'col-span-2', 'col-span-2'],
    4: ['col-span-2', 'col-span-2', 'col-span-2', 'col-span-2 lg:max-2xl:hidden'],
};

export interface RecentGame { game: Game; at: number }

interface DashboardProps extends GameTileHandlers {
    games: Game[];
    /** Most recently played first. There's at least one. */
    recent: RecentGame[];
    achievements: { enabled: boolean; hardcore: boolean };
}

/**
 * The top of the library, as a Start screen of live tiles: a banner for the
 * last game played, a row of the ones before it, and a row about how you play:
 * the game played most, achievements and the last week, each once there's
 * something to say, and games that haven't been tried in the room that's left.
 */
export const Dashboard = memo(function Dashboard({ games, recent, achievements, onPlay, onOpen }: DashboardProps) {
    const playTime = usePlayTime();
    const allProgress = useProgress();
    const [today] = useState(() => dayKey(new Date()));
    const press = { onPlay, onOpen };

    const played = recent.map(r => r.game);
    useCatchUp(played, achievements);
    const timeOf = (g: Game) => playTime.games[g.id] ?? 0;
    const progressIn = (g: Game) => {
        const progress = achievements.enabled ? progressOf(allProgress, g) : undefined;
        return progress?.total ? progress : undefined;
    };

    const [last, ...others] = recent;
    const before = others.slice(0, ROW_MAX);
    const lastProgress = progressIn(last.game);

    const favourite = games.reduce((a, b) => (timeOf(b) > timeOf(a) ? b : a), last.game);
    const earning = played.find(progressIn);
    const progress = earning && progressIn(earning);

    /** The tiles of the second row, as functions of the size and place they get there. The first gets the most room. */
    const row: ((className: string, idx: number) => ReactNode)[] = [];
    if (timeOf(favourite) >= PLAYED_ENOUGH) row.push((className, idx) => (
        <GameTile key="most" {...press} id="dashboard-most" game={favourite} idx={idx} label="most played" detail={duration(timeOf(favourite))} action="play" className={className} />
    ));
    if (progress) row.push((className, idx) => (
        <AchievementsTile key="achievements" progress={progress} idx={idx} className={className} onOpen={() => onOpen(earning, 'achievements')} />
    ));
    if (Object.keys(playTime.days).length) row.push((className, idx) => <WeekTile key="week" idx={idx} className={className} />);

    // The same ones all day.
    const untried = games.filter(g => g.core && !played.includes(g));
    const start = fnv1a(new TextEncoder().encode(today)) % (untried.length || 1);
    const suggested = [...untried.slice(start), ...untried.slice(0, start)].map(game => ({ game, label: 'not played yet', detail: game.genre }));
    // Everything's been played: games from longer ago, then.
    const older = others.slice(ROW_MAX).map(({ game, at }) => ({ game, label: 'back to it', detail: playedAgo(at) }));
    for (const { game, label, detail } of [...suggested, ...older].slice(0, ROW_MAX - row.length)) row.push((className, idx) => (
        <GameTile key={game.id} {...press} id={`dashboard-${game.id}`} game={game} idx={idx} label={label} detail={detail} action="play" className={className} />
    ));

    // One row on its own is as tall as the banner beside it, and the banner on its own as wide as both.
    const height = before.length && row.length ? 'row-span-2' : 'row-span-2 lg:row-span-4';
    const alone = !before.length && !row.length;

    return (
        <section aria-label="Dashboard" className="start-screen">
            <div className="start-grid">
                <GameTile
                    {...press}
                    banner
                    id={`recent-${last.game.id}`}
                    game={last.game}
                    idx={0}
                    label="continue"
                    detail={`${last.game.genre} · ${playedAgo(last.at)}`}
                    action="resume"
                    className={alone ? BANNER_ALONE : BANNER}
                >
                    {timeOf(last.game) >= PLAYED_ENOUGH && <p className="text-sm leading-snug"><b className="text-xl 2xl:text-2xl font-light">{duration(timeOf(last.game))}</b> played</p>}
                    {lastProgress && (
                        <>
                            <p className="text-sm leading-snug"><b className="text-xl 2xl:text-2xl font-light">{lastProgress.unlocked}</b> of {lastProgress.total} achievements</p>
                            <div className="h-1 mt-1.5 bg-current/25"><div className="h-full bg-current" style={{ width: `${(lastProgress.unlocked / lastProgress.total) * 100}%` }} /></div>
                        </>
                    )}
                </GameTile>
                {before.map(({ game, at }, i) => (
                    <GameTile
                        key={game.id}
                        {...press}
                        id={`recent-${game.id}`}
                        game={game}
                        idx={i + 1}
                        detail={playedAgo(at)}
                        action="resume"
                        // A phone has room for the first two.
                        className={`${height} ${ROW[before.length][i]} ${before.length > 1 ? 'max-md:col-span-2' : ''} ${i > 1 ? 'max-md:hidden' : ''}`}
                    />
                ))}
                {row.map((tile, i) => tile(`${height} ${ROW[row.length][i]}`, before.length + 1 + i))}
            </div>
        </section>
    );
});
