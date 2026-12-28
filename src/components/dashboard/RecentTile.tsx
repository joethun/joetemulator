'use client';

import type { RecentGame } from '@/components/dashboard/Dashboard';
import type { GameTileHandlers } from '@/components/library/GameCard';
import { useTilePress } from '@/hooks/useTilePress';
import { playedAgo } from '@/lib/library/recent';
import { tilt } from '@/lib/tilt';

interface RecentTileProps extends GameTileHandlers {
    /** Most recently played first. */
    recent: RecentGame[];
    idx: number;
    className: string;
}

/**
 * The games played before the last one, by name only: their boxes are in the
 * library right below, and a second set of them up here is a lot to look at.
 */
export function RecentTile({ recent, idx, className, onPlay, onOpen }: RecentTileProps) {
    return (
        <section aria-label="Recently played" className={`bg-surface py-3 md:py-4 overflow-hidden metro-enter ${className}`} style={{ animationDelay: `${idx * 0.04}s` }}>
            <p aria-hidden className="px-4 md:px-5 pb-1 md:pb-2 text-sm text-subtle lowercase leading-snug">recently played</p>
            <ul>
                {/* The narrowest phones have room for three. */}
                {recent.map(r => <li key={r.game.id} className="max-[23rem]:nth-4:hidden"><Row {...r} onPlay={onPlay} onOpen={onOpen} /></li>)}
            </ul>
        </section>
    );
}

/** Pressed as a library tile is: a click resumes it, and right-click opens its page. */
function Row({ game, at, onPlay, onOpen }: RecentGame & GameTileHandlers) {
    const press = useTilePress(() => onPlay(game), () => onOpen(game, 'saves'));
    const ago = playedAgo(at);
    return (
        <div
            {...press.props}
            aria-label={`Resume ${game.title}, ${ago}`}
            data-pad-id={`recent-${game.id}`}
            data-pad-a="resume"
            {...tilt}
            className="pad-hover px-4 md:px-5 py-1.5 2xl:py-2.5 select-none [-webkit-touch-callout:none] hover:bg-fg/15 pad-focus:bg-fg/15 data-selected:bg-fg/15 focus-visible:-outline-offset-2"
        >
            <p title={game.title} className="truncate text-sm 2xl:text-base leading-tight">{game.title}</p>
            <p className="truncate text-xs 2xl:text-sm leading-snug text-subtle">{ago}</p>
        </div>
    );
}
