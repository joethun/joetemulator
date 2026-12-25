'use client';

import { useEffect, useEffectEvent, type ReactNode } from 'react';
import type { Game } from '@/types';
import { Badge } from '@/components/cheevos/Badge';
import { LiveFaces } from '@/components/dashboard/LiveFaces';
import { fetchLibraryAchievements } from '@/lib/cheevos/library';
import { loadProgress, progressOf, type GameProgress, type Highlight } from '@/lib/cheevos/progress';
import { getCachedHash, loadCredentials } from '@/lib/cheevos/store';
import { tilt } from '@/lib/tilt';

/** Progress is asked for again when what's known is older than this, for what was unlocked somewhere else. */
const STALE_MS = 24 * 60 * 60 * 1000;
/** How many of the last games played are asked about. */
const ASK_ABOUT = 3;

let asking = false;

/**
 * Catch up on the last few games played. Only those RetroAchievements has
 * identified before: that takes reading the whole game, which isn't worth it for a tile.
 */
async function catchUp(recent: Game[], hardcore: boolean) {
    if (asking) return;
    asking = true;
    for (const game of recent.filter(g => g.core && getCachedHash(g.core, g.fileName ?? '')).slice(0, ASK_ABOUT)) {
        const known = progressOf(loadProgress(), game);
        if (known && known.hardcore === hardcore && Date.now() - known.at < STALE_MS) continue;
        const result = await fetchLibraryAchievements(game, hardcore);
        // The others would get the same answer.
        if (result.kind === 'logged-out' || result.kind === 'error') break;
    }
    asking = false;
}

/** Catch up on what was unlocked elsewhere, once each time the dashboard opens. */
export function useCatchUp(recent: Game[], { enabled, hardcore }: { enabled: boolean; hardcore: boolean }) {
    const opened = useEffectEvent(() => { if (enabled && loadCredentials()) void catchUp(recent, hardcore); });
    useEffect(() => opened(), []);
}

interface AchievementsTileProps {
    progress: GameProgress;
    idx: number;
    onOpen: () => void;
    className: string;
}

/** Achievements in a game: how far along, the last one unlocked, and one to go for. */
export function AchievementsTile({ progress, idx, onOpen, className }: AchievementsTileProps) {
    const { title, badgeUrl, unlocked, total, pointsUnlocked, latest, next } = progress;
    const faces: ReactNode[] = [
        <Face key="progress" label="achievements">
            <div className="flex items-start gap-3">
                {/* Room for it on a wide tile. */}
                <div className="hidden @min-[15rem]:block"><Badge url={badgeUrl} size={48} /></div>
                <p className="min-w-0 leading-none text-[1.65rem] @min-[11rem]:text-4xl font-light whitespace-nowrap">
                    {unlocked}<span className="text-base @min-[11rem]:text-xl opacity-90"> of {total}</span>
                </p>
            </div>
            <div className="h-1.5 mt-3 bg-current/25"><div className="h-full bg-current" style={{ width: `${(unlocked / total) * 100}%` }} /></div>
            <p className="text-xs @min-[11rem]:text-sm font-semibold leading-snug line-clamp-2 mt-2.5">{title}</p>
            <p className="text-[11px] @min-[11rem]:text-xs leading-snug opacity-90">{points(pointsUnlocked)}</p>
        </Face>,
    ];
    if (latest) faces.push(<Face key="latest" label="last unlocked"><HighlightRow {...latest} /></Face>);
    if (next) faces.push(<Face key="next" label="one to go for"><HighlightRow {...next} locked /></Face>);

    return (
        <button
            type="button"
            onClick={onOpen}
            aria-label={`Achievements in ${title}: ${unlocked} of ${total} unlocked`}
            data-pad-id="dashboard-achievements"
            data-pad-a="achievements"
            {...tilt}
            className={`@container pad-hover tile-press text-left metro-enter ${className}`}
            style={{ animationDelay: `${idx * 0.04}s` }}
        >
            <span className="tile-frame block relative h-full overflow-hidden bg-accent text-on-accent">
                <LiveFaces faces={faces} idx={idx} />
            </span>
        </button>
    );
}

const points = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

/** One side of the tile, with what it is along the bottom, as on a phone's tiles. */
function Face({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="absolute inset-0 p-3 flex flex-col">
            <div className="flex-1 min-h-0 overflow-hidden">{children}</div>
            <p className="text-[11px] @min-[11rem]:text-xs leading-snug lowercase pt-1">{label}</p>
        </div>
    );
}

function HighlightRow({ title, description, points: worth, badgeUrl, locked }: Highlight & { locked?: boolean }) {
    return (
        <div className="flex flex-col @min-[15rem]:flex-row gap-2 @min-[15rem]:gap-3">
            <div className="shrink-0 flex items-center gap-2">
                <div className={locked ? 'grayscale opacity-70' : ''}><Badge url={badgeUrl} size={40} /></div>
                <span className="@min-[15rem]:hidden text-[11px] opacity-90">{points(worth)}</span>
            </div>
            <div className="min-w-0">
                <p className="text-[13px] @min-[11rem]:text-[15px] leading-tight line-clamp-2">{title}</p>
                <p className="text-[11px] @min-[11rem]:text-xs leading-snug opacity-90 line-clamp-2 mt-0.5">{description}</p>
            </div>
        </div>
    );
}
