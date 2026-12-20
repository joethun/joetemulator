'use client';

import { useEffect, useState } from 'react';
import type { Game } from '@/types';
import { AchievementsEmptyState, AchievementsView } from '@/components/cheevos/AchievementsView';
import { RetroAchievementsPageButton } from '@/components/cheevos/RetroAchievementsPageButton';
import { fetchLibraryAchievements, type LibraryAchievementsResult } from '@/lib/cheevos/library';
import { CHEEVOS_MESSAGE } from '@/lib/cheevos/store';

/** A library game's RetroAchievements, on its page. Keyed by game id by the
 *  caller, so a different game always starts from "Loading". */
export function GameAchievementsPanel({ game, hardcore }: { game: Game; hardcore: boolean }) {
    const [current, setCurrent] = useState<LibraryAchievementsResult | null>(null);

    useEffect(() => {
        let active = true;
        fetchLibraryAchievements(game, hardcore).then(value => {
            if (active) setCurrent(value);
        });
        return () => { active = false; };
    }, [game, hardcore]);

    if (!current) return <AchievementsEmptyState kind="loading" text={CHEEVOS_MESSAGE.identifying} />;
    if (current.kind !== 'ok') return <AchievementsEmptyState kind={current.kind} text={current.message} />;
    return (
        <div className="flex flex-col gap-8">
            <AchievementsView summary={current.summary} buckets={current.buckets} hardcore={hardcore} />
            <div><RetroAchievementsPageButton gameId={current.gameId} /></div>
        </div>
    );
}
