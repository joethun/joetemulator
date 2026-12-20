'use client';

import { memo, useEffect, useState, type ReactNode } from 'react';
import Image from 'next/image';
import type { Game } from '@/types';
import type { GameTab } from '@/hooks/useGameRoute';
import { useTilePress } from '@/hooks/useTilePress';
import { useCoverSrc } from '@/lib/cover-storage';
import { fetchStates } from '@/lib/savestates';
import { gameSaveName } from '@/lib/utils';
import { playedAgo } from '@/lib/recent';
import { tilt } from '@/lib/tilt';

/** How long each face of a live tile shows before the next slides up. */
const LIVE_INTERVAL_MS = 6000;
/** The first flip waits this long, plus a little more for each tile after the first. */
const LIVE_FIRST_FLIP_MS = 2500;
const LIVE_TILE_OFFSET_MS = 1500;

interface RecentTileProps {
    game: Game;
    at: number;
    idx: number;
    onPlay: (game: Game) => void;
    onOpen: (game: Game, tab?: GameTab) => void;
    className?: string;
}

/**
 * A "jump back in" card. Every game gets the same 4:3 live tile (a game
 * screen's shape), sliding between its box art and a screenshot of its
 * latest save; the title and when you last played sit underneath, never
 * over the art. Clicking resumes; right-click opens the game's page.
 */
export const RecentTile = memo(({ game, at, idx, onPlay, onOpen, className = '' }: RecentTileProps) => {
    const coverSrc = useCoverSrc(game.coverArt);
    const [coverFailed, setCoverFailed] = useState<string>();
    const shot = useLatestSaveShot(gameSaveName(game));
    const press = useTilePress(() => onPlay(game), () => onOpen(game, 'saves'));

    const faces: ReactNode[] = [];
    if (coverSrc && coverFailed !== coverSrc) {
        // Box art comes in every shape, so the whole cover sits centred on a
        // blurred, darkened copy of itself that fills the frame: no black bars.
        faces.push(
            <div className="absolute inset-0 overflow-hidden bg-black">
                <Image
                    src={coverSrc}
                    alt=""
                    fill
                    sizes="160px"
                    draggable={false}
                    aria-hidden
                    className="scale-125 blur-xl brightness-[0.45] saturate-150"
                    style={{ objectFit: 'cover' }}
                />
                <Image
                    src={coverSrc}
                    alt=""
                    fill
                    sizes="(min-width: 768px) 280px, 50vw"
                    draggable={false}
                    onError={() => setCoverFailed(coverSrc)}
                    className="p-[6%]"
                    style={{ objectFit: 'contain' }}
                />
            </div>,
        );
    }
    if (shot) {
        faces.push(
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={shot}
                alt=""
                draggable={false}
                className="absolute inset-0 w-full h-full object-cover bg-black select-none"
                style={{ imageRendering: 'pixelated' }}
            />,
        );
    }
    if (!faces.length) {
        // No art and never saved: the name on the accent, like a library tile without art.
        faces.push(
            <div className="absolute inset-0 bg-accent text-on-accent p-3 flex items-end">
                <span className="text-xl font-light leading-tight break-words">{game.title}</span>
            </div>,
        );
    }

    return (
        <div
            {...press.props}
            role="button"
            tabIndex={0}
            aria-label={`Resume ${game.title}`}
            aria-keyshortcuts="Shift+F10"
            data-selected={press.selected || undefined}
            data-pad-id={`recent-${game.id}`}
            data-pad-a="resume"
            data-pad-x="details"
            {...tilt}
            className={`pad-hover tile-press min-w-0 flex flex-col gap-2.5 select-none [-webkit-touch-callout:none] metro-enter ${className}`}
            style={{ animationDelay: `${idx * 0.05}s` }}
        >
            <LiveFaces faces={faces} delayMs={LIVE_FIRST_FLIP_MS + idx * LIVE_TILE_OFFSET_MS} />
            <div className="min-w-0">
                <p className="text-[15px] leading-snug break-words">{game.title}</p>
                <p className="text-xs text-subtle mt-0.5">{game.genre} · {playedAgo(at)}</p>
            </div>
        </div>
    );
});
RecentTile.displayName = 'RecentTile';

/**
 * The live tile itself, 4:3. With more than one face it slides the next one
 * up every few seconds, as Start-screen tiles do (and holds still for people
 * who've asked for reduced motion).
 */
function LiveFaces({ faces, delayMs }: { faces: ReactNode[]; delayMs: number }) {
    const step = useLiveStep(faces.length > 1, delayMs);
    const n = faces.length;
    return (
        <div className="tile-frame relative w-full aspect-[4/3] overflow-hidden shrink-0 bg-black">
            {/* Keys follow the step, so the face that was showing keeps its element
                and swaps its animation from sliding in to sliding out. */}
            {step > 0 && n > 1 && (
                <div key={step - 1} className="absolute inset-0" style={{ animation: 'live-out 0.8s var(--ease-metro) forwards' }}>
                    {faces[(step - 1) % n]}
                </div>
            )}
            <div key={step} className="absolute inset-0" style={step > 0 && n > 1 ? { animation: 'live-in 0.8s var(--ease-metro) both' } : undefined}>
                {faces[step % n]}
            </div>
        </div>
    );
}

function useLiveStep(enabled: boolean, delayMs: number) {
    const [step, setStep] = useState(0);
    useEffect(() => {
        if (!enabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        let interval: ReturnType<typeof setInterval> | undefined;
        const first = setTimeout(() => {
            setStep(s => s + 1);
            interval = setInterval(() => setStep(s => s + 1), LIVE_INTERVAL_MS);
        }, delayMs);
        return () => {
            clearTimeout(first);
            clearInterval(interval);
        };
    }, [enabled, delayMs]);
    return step;
}

/** Screenshot of the game's newest save (state or in-game save), if it has one. */
function useLatestSaveShot(gameName: string) {
    const [shot, setShot] = useState<{ game: string; url: string | null } | null>(null);
    useEffect(() => {
        let active = true;
        fetchStates(gameName)
            .then(list => { if (active) setShot({ game: gameName, url: list.find(s => s.thumbnail)?.thumbnail ?? null }); })
            .catch(() => {});
        return () => { active = false; };
    }, [gameName]);
    return shot?.game === gameName ? shot.url : null;
}
