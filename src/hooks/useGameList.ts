import { useMemo } from 'react';
import { Game } from '@/types';
import { getSystemCategory } from '@/lib/constants';
import { gameSaveName, groupBy } from '@/lib/utils';

/** The library grouped by system, sorted, and narrowed to the search. */
export function useGameList(
    games: Game[],
    uploads: Record<number, Game>,
    searchQuery: string
) {
    // Apart from the search, so typing only filters.
    const sorted = useMemo(() => {
        const ids = new Set(games.map(g => g.id));
        return [...games, ...Object.values(uploads).filter(u => !ids.has(u.id))]
            .map(game => ({ game, category: getSystemCategory(game.core) }))
            .sort((a, b) =>
                a.category.localeCompare(b.category) ||
                a.game.genre.localeCompare(b.game.genre) ||
                a.game.title.localeCompare(b.game.title)
            );
    }, [games, uploads]);

    return useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const matches = q
            ? sorted.filter(({ game, category }) =>
                [game.title, gameSaveName(game), game.genre, category].some(text => text.toLowerCase().includes(q)))
            : sorted;
        const groups = groupBy(matches, ({ game, category }) =>
            category === 'Other' ? game.genre : `${category} ${game.genre}`);

        return {
            total: sorted.length,
            count: matches.length,
            groups: Array.from(groups, ([title, items]) => ({ title, games: items.map(m => m.game) })),
        };
    }, [sorted, searchQuery]);
}
