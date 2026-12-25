'use client';

import { memo } from 'react';
import Image from 'next/image';
import { Game } from '@/types';
import { getSystemAspectRatio } from '@/lib/constants';
import { tilt } from '@/lib/tilt';
import type { GameTab } from '@/hooks/useGameRoute';
import { usePresence } from '@/hooks/usePresence';
import { useTilePress } from '@/hooks/useTilePress';
import { useCover } from '@/lib/cover-storage';
import { FlyingDots, ProgressBar } from '@/components/emulator/shared';

export interface GameTileHandlers {
    /** Open the game's page, optionally on one of its pivots. */
    onOpen: (game: Game, tab?: GameTab) => void;
    onPlay: (game: Game) => void;
}

interface GameCardProps extends GameTileHandlers {
    game: Game;
}

/** As long as the overlay's transition below. */
const UPLOAD_FADE_MS = 300;

const UploadOverlay = memo(({ progress, isClosing }: { progress?: number; isClosing: boolean }) => {
    const pct = Math.round(progress ?? 0);
    return (
        <div className={`absolute inset-x-0 bottom-0 z-10 px-3 pt-2.5 pb-3 bg-page/90 transition-opacity duration-300 ${isClosing ? 'opacity-0' : 'opacity-100'}`}>
            <div className="flex items-baseline justify-between gap-2 mb-2 text-sm">
                <span className="lowercase">uploading</span>
                <span className="tabular-nums text-subtle">{pct}%</span>
            </div>
            <ProgressBar value={pct} />
        </div>
    );
});
UploadOverlay.displayName = 'UploadOverlay';

/**
 * A game as a tile: just its box art, as in the original library. A game
 * without art is a plain accent tile with its name. Clicking plays;
 * right-click (or a long press) opens the game's page.
 */
export const GameCard = memo(({ game, onOpen, onPlay }: GameCardProps) => {
    const isUploading = game.progress !== undefined;
    const upload = usePresence(isUploading && game, UPLOAD_FADE_MS);
    const { src: coverSrc, onError } = useCover(game.coverArt);
    // A custom cover's object URL resolves asynchronously; render nothing until
    // it does, as while an auto cover is loading.
    const coverPending = game.coverLoading || coverSrc === undefined;
    const hasArt = !coverPending && !!coverSrc;
    const press = useTilePress(() => onPlay(game), () => onOpen(game, 'saves'));

    return (
        <div
            {...press.props}
            role="button"
            tabIndex={isUploading ? -1 : 0}
            aria-label={`Play ${game.title}`}
            aria-keyshortcuts="Shift+F10"
            data-selected={press.selected || undefined}
            // Controller: A plays, X opens the game's page (as right-click does).
            data-pad-id={`game-${game.id}`}
            data-pad-a="play"
            data-pad-x="details"
            {...(isUploading ? {} : tilt)}
            className={`pad-hover tile-frame relative overflow-hidden w-full select-none [-webkit-touch-callout:none] ${isUploading ? 'pointer-events-none' : ''} ${hasArt || coverPending ? 'bg-surface' : 'bg-accent text-on-accent'}`}
            style={{ aspectRatio: getSystemAspectRatio(game.genre) }}
        >
            {upload.shown && <UploadOverlay progress={upload.shown.progress} isClosing={upload.isClosing} />}

            {coverPending ? (
                !isUploading && <FlyingDots className="absolute inset-x-0 bottom-4" />
            ) : hasArt ? (
                <Image
                    src={coverSrc}
                    alt=""
                    fill
                    sizes="(min-width: 768px) 260px, 50vw"
                    loading="eager"
                    draggable={false}
                    onError={onError}
                    style={{ objectFit: game.coverArtFit || 'cover', objectPosition: 'center', userSelect: 'none' }}
                />
            ) : (
                <div className="@container absolute inset-0 p-3 flex items-end">
                    <span className={`${tileTitleSize(game.title)} font-light leading-tight break-words`}>
                        {game.title}
                    </span>
                </div>
            )}
        </div>
    );
});

GameCard.displayName = 'GameCard';

/**
 * Title size for a tile without art: from the tile's width (narrow portrait
 * tiles get smaller type) and the title's length, so the whole name fits.
 */
function tileTitleSize(title: string) {
    if (title.length <= 14) return 'text-[clamp(1.05rem,15cqi,1.6rem)]';
    if (title.length <= 28) return 'text-[clamp(0.95rem,12cqi,1.3rem)]';
    return 'text-[clamp(0.8125rem,9.5cqi,1.05rem)]';
}
