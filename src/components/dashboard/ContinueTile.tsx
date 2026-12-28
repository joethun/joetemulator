'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';
import { LiveFaces } from '@/components/dashboard/LiveFaces';
import { GameBox } from '@/components/game/GameBox';
import { Screenshot } from '@/components/game/Screenshot';
import type { GameTileHandlers } from '@/components/library/GameCard';
import { useSaveStates } from '@/hooks/useSaveStates';
import { useTilePress } from '@/hooks/useTilePress';
import { useBoxAspect } from '@/lib/boxes/kinds';
import { useCover, type Cover } from '@/lib/library/custom-art';
import { gameSaveName } from '@/lib/library/game';
import { tilt } from '@/lib/tilt';
import type { Game } from '@/types';

interface ContinueTileProps extends GameTileHandlers {
    game: Game;
    /** Under the title. */
    detail: string;
    /** More about the game, along the bottom. */
    children?: ReactNode;
    className: string;
}

/**
 * The last game played, as a banner: a live tile that slides between its box
 * and a screenshot of its latest save, on a blurred copy of its cover. Clicking
 * resumes it; right-click opens its page.
 */
export function ContinueTile({ game, detail, children, className, onPlay, onOpen }: ContinueTileProps) {
    const cover = useCover(game.coverArt);
    // A screenshot of its newest save (state or in-game save), if it has one.
    const shot = useSaveStates(gameSaveName(game))?.find(s => s.thumbnail)?.thumbnail;
    const press = useTilePress(() => onPlay(game), () => onOpen(game, 'saves'));

    const faces: ReactNode[] = [];
    if (cover.src || !shot) faces.push(<BoxFace game={game} cover={cover} />);
    if (shot) faces.push(<Screenshot src={shot} system={game.core} />);

    return (
        <div
            {...press.props}
            aria-label={`Continue: resume ${game.title}, ${detail}`}
            data-pad-id={`recent-${game.id}`}
            data-pad-a="resume"
            {...tilt}
            className={`[container-type:size] pad-hover tile-press select-none [-webkit-touch-callout:none] metro-enter ${className}`}
        >
            <div className="tile-frame relative h-full flex flex-col md:flex-row overflow-hidden bg-hover text-white">
                {cover.src && (
                    // Dark enough for white type on any cover.
                    <Image
                        src={cover.src}
                        alt=""
                        fill
                        sizes="160px"
                        draggable={false}
                        aria-hidden
                        className="scale-125 brightness-[0.45] saturate-[1.7] blur-2xl"
                        style={{ objectFit: 'cover' }}
                    />
                )}
                <div className="relative min-h-0 flex-1 md:flex-none md:w-[46%]">
                    <LiveFaces faces={faces} idx={0} />
                </div>
                <div className="relative shrink-0 md:flex-1 min-w-0 flex flex-col p-4 md:p-6 2xl:p-8">
                    <p className="text-sm md:text-base lowercase leading-snug">continue</p>
                    <p className={`${titleSize(game.title)} font-light tracking-tight leading-[1.05] pb-[0.12em] shrink-0 break-words line-clamp-3 md:mt-1`}>{game.title}</p>
                    <p className="text-sm md:text-base leading-snug opacity-90 md:mt-1">{detail}</p>
                    <div className="max-md:hidden mt-auto pt-3">{children}</div>
                </div>
            </div>
        </div>
    );
}

/** As big as its place on the banner has room for, from the banner's size and how long the title is. */
function titleSize(title: string): string {
    if (title.length <= 16) return 'text-3xl md:text-[clamp(1.75rem,min(8.2cqw,15cqh),5rem)]';
    if (title.length <= 32) return 'text-3xl md:text-[clamp(1.6rem,min(6.4cqw,12.5cqh),4rem)]';
    if (title.length <= 48) return 'text-2xl md:text-[clamp(1.4rem,min(5cqw,10cqh),3rem)]';
    return 'text-xl md:text-[clamp(1.25rem,min(4cqw,8.5cqh),2.5rem)]';
}

/** The game's box, as big as it goes, less some room to turn in. */
function BoxFace({ game, cover }: { game: Game; cover: Cover }) {
    const aspect = useBoxAspect(game.genre);
    return (
        <div className="absolute inset-0 [container-type:size]">
            <GameBox
                game={game}
                cover={cover}
                sizes="(min-width: 1024px) 420px, 100vw"
                className="absolute inset-0 m-auto"
                style={{ aspectRatio: aspect, width: `min(80cqw, calc(82cqh * ${aspect}))` }}
            >
                {cover.src === null && (
                    <p className="absolute inset-0 p-[8%] flex items-end font-light leading-tight break-words text-2xl">{game.title}</p>
                )}
            </GameBox>
        </div>
    );
}
