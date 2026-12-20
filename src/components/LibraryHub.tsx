'use client';

import { memo } from 'react';
import { Plus, SearchX } from 'lucide-react';
import type { Game } from '@/types';
import { GameCard, type GameTileHandlers } from '@/components/GameCard';
import { RecentTile } from '@/components/RecentTile';
import { Button } from '@/components/Button';
import { EmptyState, stagger } from '@/components/emulator/shared';

/** Tiles fill the width in as many columns as fit; one system's tiles share a shape. */
const GROUP_GRID = 'grid gap-2 grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]';

/** "Jump back in": one even row of equal tiles, each capped a little above a
 *  library tile's width. Four across on wide screens, three on tablets (the
 *  fourth waits), two by two on phones. */
const RECENT_GRID = 'grid gap-x-3 gap-y-5 items-start grid-cols-2 md:grid-cols-3 lg:grid-cols-4 md:max-w-[calc(3*17rem+2*0.75rem)] lg:max-w-[calc(4*17rem+3*0.75rem)]';

/** How many recently played games "jump back in" shows. */
const RECENT_MAX = 4;

/** Entrance stagger, capped so a big library doesn't trickle in for seconds. */
const tileDelay = (i: number) => stagger(Math.min(i, 24));

export interface RecentGame { game: Game; at: number }

interface LibraryHubProps {
    /** Games in the library, including in-flight uploads. */
    total: number;
    /** Games matching the search. */
    count: number;
    groupedGames: Record<string, Game[]>;
    searchQuery: string;
    /** Most recently played first. */
    recent: RecentGame[];
    handlers: GameTileHandlers & { onAddGame: () => void };
}

/** Scroll position kept across a visit to a game's page, which unmounts the hub. */
const savedScroll = { y: 0 };

/** Ref callback: put the page back where it was, and follow its scrolling. */
function keepScroll(el: HTMLDivElement | null) {
    if (!el) return;
    if (savedScroll.y) requestAnimationFrame(() => window.scrollTo(0, savedScroll.y));
    const onScroll = () => { savedScroll.y = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
}

/**
 * The library: a "jump back in" row of recently played games, then a group
 * per system, top to bottom.
 */
export const LibraryHub = memo(function LibraryHub({
    total, count, groupedGames, searchQuery, recent, handlers,
}: LibraryHubProps) {

    if (!total)
        return (
            <div className="px-5 md:px-12 max-w-3xl py-4 md:py-10">
                <p className="text-5xl md:text-7xl font-light lowercase tracking-tight leading-[1.05] metro-enter">
                    nothing here yet
                </p>
                <p className="text-lg text-subtle mt-5 max-w-xl metro-enter" style={{ animationDelay: '0.06s' }}>
                    Drop game files anywhere on this page, or pick them from your computer.
                    Games and saves stay in your browser.
                </p>
                <div className="mt-10 metro-enter" style={{ animationDelay: '0.12s' }}>
                    <Button variant="primary" onClick={handlers.onAddGame}>
                        <Plus className="w-4 h-4" strokeWidth={2.5} />
                        add games
                    </Button>
                </div>
            </div>
        );

    if (!count)
        return (
            <div className="px-5 md:px-12">
                <EmptyState icon={SearchX} title="no results" text={`Nothing in your library matches "${searchQuery}".`} className="py-10" />
            </div>
        );

    const showRecent = !searchQuery && recent.length > 0;
    const groups = Object.entries(groupedGames);
    let offset = showRecent ? Math.min(recent.length, RECENT_MAX) : 0;
    const groupOffsets = groups.map(([, games]) => { const start = offset; offset += games.length; return start; });

    return (
        <div ref={keepScroll} className="flex flex-col gap-10 md:gap-12 px-5 md:px-12 pb-6 md:pb-16">
            {showRecent && (
                <section aria-label="Jump back in">
                    <GroupHeader title="jump back in" idx={0} />
                    <div className={RECENT_GRID}>
                        {recent.slice(0, RECENT_MAX).map(({ game, at }, i) => (
                            <RecentTile key={game.id} game={game} at={at} idx={i} onPlay={handlers.onPlay} onOpen={handlers.onOpen} className={i === 3 ? 'md:max-lg:hidden' : ''} />
                        ))}
                    </div>
                </section>
            )}

            {groups.map(([cat, games], gi) => (
                <section key={cat} aria-label={cat}>
                    <GroupHeader title={cat} detail={String(games.length)} idx={groupOffsets[gi]} />
                    <div className={GROUP_GRID}>
                        {games.map((g, localIdx) => {
                            const idx = groupOffsets[gi] + localIdx;
                            return (
                                <div key={g.id} className="metro-enter" style={{ animationDelay: tileDelay(idx) }}>
                                    <GameCard game={g} onOpen={handlers.onOpen} onPlay={handlers.onPlay} priority={idx < 12} />
                                </div>
                            );
                        })}
                    </div>
                </section>
            ))}
        </div>
    );
});

function GroupHeader({ title, detail, idx }: { title: string; detail?: string; idx: number }) {
    return (
        <h2 className="flex items-baseline gap-3 min-h-12 py-1.5 mb-1 max-w-full metro-enter" style={{ animationDelay: tileDelay(idx) }}>
            <span className="text-xl md:text-2xl font-light leading-tight break-words">{title}</span>
            {detail && <span className="text-sm text-subtle">{detail}</span>}
        </h2>
    );
}
