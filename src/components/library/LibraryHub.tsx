'use client';

import { Plus, SearchX } from 'lucide-react';
import { Dashboard } from '@/components/dashboard/Dashboard';
import { GameCard, type GameTileHandlers } from '@/components/library/GameCard';
import { Button } from '@/components/ui/Button';
import { EmptyState, stagger } from '@/components/ui/lists';
import type { GameList } from '@/hooks/useGameList';
import { useLastPlayed } from '@/lib/library/recent';
import type { Game } from '@/types';

/** Tiles fill the width in as many columns as fit; one system's tiles share a shape. */
const GROUP_GRID = 'grid gap-2 grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] sm:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] lg:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]';

/** About how many tiles of the dashboard come in before the first group does. */
const DASHBOARD_TILES = 4;

/** Entrance stagger, capped so a big library doesn't trickle in for seconds. */
const tileDelay = (i: number) => stagger(Math.min(i, 24));

interface LibraryHubProps extends GameList, GameTileHandlers {
    games: Game[];
    searchQuery: string;
    onAddGame: () => void;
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
 * The library: the dashboard, once something has been played, then a group per
 * system, top to bottom.
 */
export function LibraryHub({ games, total, count, groups, searchQuery, onOpen, onPlay, onAddGame }: LibraryHubProps) {
    const lastPlayed = useLastPlayed();
    const recent = games
        .filter(g => lastPlayed[g.id])
        .map(game => ({ game, at: lastPlayed[game.id] }))
        .sort((a, b) => b.at - a.at);

    if (!total)
        return (
            <div className="px-5 md:px-12 max-w-3xl py-4 md:py-10">
                <p className="text-5xl md:text-7xl font-light lowercase tracking-tight leading-[1.05] metro-enter">
                    nothing here yet
                </p>
                <p className="text-lg text-subtle mt-5 max-w-xl metro-enter" style={{ animationDelay: '0.06s' }}>
                    Drop game files anywhere on this page, or pick them from your computer.
                </p>
                <div className="mt-10 metro-enter" style={{ animationDelay: '0.12s' }}>
                    <Button variant="primary" onClick={onAddGame}>
                        <Plus className="w-4 h-4" strokeWidth={2.5} />
                        add games
                    </Button>
                </div>
            </div>
        );

    if (!count)
        return (
            <div className="px-5 md:px-12">
                <EmptyState icon={SearchX} title="no results" text={`Nothing in your library matches "${searchQuery}".`} />
            </div>
        );

    const showDashboard = !searchQuery && recent.length > 0;
    const groupOffsets = offsets(showDashboard ? DASHBOARD_TILES : 0, groups);

    return (
        // Raised by the room the first header has above its text, to start level with the settings.
        <div ref={keepScroll} className="-mt-[9px] flex flex-col gap-10 md:gap-12 px-5 md:px-12 pb-6 md:pb-16">
            {showDashboard && (
                // Its tiles start level with the letters headers would have.
                <div className="mt-[15px]">
                    <Dashboard recent={recent} onPlay={onPlay} onOpen={onOpen} />
                </div>
            )}

            {groups.map(({ title, games: group }, gi) => (
                <section key={title} aria-label={title}>
                    <GroupHeader title={title} detail={String(group.length)} idx={groupOffsets[gi]} />
                    <div className={GROUP_GRID}>
                        {group.map((g, i) => (
                            <div key={g.id} className="metro-enter" style={{ animationDelay: tileDelay(groupOffsets[gi] + i) }}>
                                <GameCard game={g} onOpen={onOpen} onPlay={onPlay} />
                            </div>
                        ))}
                    </div>
                </section>
            ))}
        </div>
    );
}

/** Where each group starts, counting tiles down the page from `first`. */
function offsets(first: number, groups: GameList['groups']): number[] {
    const out = [first];
    for (const { games } of groups) out.push(out[out.length - 1] + games.length);
    return out;
}

function GroupHeader({ title, detail, idx }: { title: string; detail?: string; idx: number }) {
    return (
        <h2 className="flex items-baseline gap-3 min-h-12 py-1.5 mb-1 max-w-full metro-enter" style={{ animationDelay: tileDelay(idx) }}>
            <span className="text-xl md:text-2xl font-light leading-tight break-words">{title}</span>
            {detail && <span className="text-sm text-subtle">{detail}</span>}
        </h2>
    );
}
