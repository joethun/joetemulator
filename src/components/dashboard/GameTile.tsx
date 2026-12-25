'use client';

import type { ReactNode } from 'react';
import Image from 'next/image';
import type { Game } from '@/types';
import type { GameTileHandlers } from '@/components/GameCard';
import { GameBox } from '@/components/GameBox';
import { LiveFaces } from '@/components/dashboard/LiveFaces';
import { Screenshot } from '@/components/Screenshot';
import { useSaveStates } from '@/hooks/useSaveStates';
import { useTilePress } from '@/hooks/useTilePress';
import { useBoxAspect } from '@/lib/boxes';
import { useCover } from '@/lib/cover-storage';
import { tilt } from '@/lib/tilt';
import { gameSaveName } from '@/lib/utils';

interface GameTileProps extends GameTileHandlers {
    game: Game;
    /** Where it is on the dashboard, which is what a controller finds it by again. */
    id: string;
    idx: number;
    /** Why it's here: "most played". Over the title on the banner, or else in front of the detail. */
    label?: string;
    /** Under the title. */
    detail: string;
    /** What pressing it is called. */
    action: 'resume' | 'play';
    /** The banner, for the last game played. */
    banner?: boolean;
    /** More about the game, on the banner. */
    children?: ReactNode;
    className: string;
}

/**
 * A game on the dashboard: a live tile that slides between its box and a
 * screenshot of its latest save, on a blurred copy of its cover. Its name is
 * never on the art. Clicking plays it; right-click opens its page.
 */
export function GameTile({ game, id, idx, label, detail, action, banner, children, className, onPlay, onOpen }: GameTileProps) {
    const cover = useCover(game.coverArt);
    // A screenshot of its newest save (state or in-game save), if it has one.
    const shot = useSaveStates(gameSaveName(game))?.find(s => s.thumbnail)?.thumbnail;
    const press = useTilePress(() => onPlay(game), () => onOpen(game, 'saves'));

    const faces: ReactNode[] = [];
    if (cover.src || !shot) faces.push(<BoxFace game={game} cover={cover} banner={banner} />);
    if (shot) faces.push(<Screenshot src={shot} system={game.core} />);

    return (
        <div
            {...press.props}
            role="button"
            tabIndex={0}
            aria-label={`${label ? `${label}: ` : ''}${action} ${game.title}, ${detail}`}
            aria-keyshortcuts="Shift+F10"
            data-selected={press.selected || undefined}
            data-pad-id={id}
            data-pad-a={action}
            data-pad-x="details"
            {...tilt}
            className={`${banner ? '[container-type:size]' : ''} pad-hover tile-press select-none [-webkit-touch-callout:none] metro-enter ${className}`}
            style={{ animationDelay: `${idx * 0.04}s` }}
        >
            <div className={`tile-frame relative h-full flex flex-col overflow-hidden bg-hover text-white ${banner ? 'md:flex-row' : ''}`}>
                {cover.src && (
                    // Dark enough for white type on any cover.
                    <Image
                        src={cover.src}
                        alt=""
                        fill
                        sizes="160px"
                        draggable={false}
                        aria-hidden
                        className={`scale-125 brightness-[0.45] saturate-[1.7] ${banner ? 'blur-2xl' : 'blur-xl'}`}
                        style={{ objectFit: 'cover' }}
                    />
                )}
                <div className={`relative min-h-0 ${banner ? 'flex-1 md:flex-none md:w-[46%]' : 'flex-1'}`}>
                    <LiveFaces faces={faces} idx={idx} />
                </div>
                {banner ? (
                    <div className="relative shrink-0 md:flex-1 min-w-0 flex flex-col p-4 md:p-6 2xl:p-8">
                        <p className="text-sm md:text-base lowercase leading-snug">{label}</p>
                        <p className={`${bannerTitleSize(game.title)} font-light tracking-tight leading-[1.05] pb-[0.12em] shrink-0 break-words line-clamp-3 md:mt-1`}>{game.title}</p>
                        <p className="text-sm md:text-base leading-snug opacity-90 md:mt-1">{detail}</p>
                        <div className="max-md:hidden mt-auto pt-3">{children}</div>
                    </div>
                ) : (
                    // The same height on every tile: always two lines, sized by the screen rather than the
                    // tile. A title too long for its line is cut short.
                    <div className="relative shrink-0 px-3 md:px-3.5 pt-2 md:pt-2.5 pb-2.5 md:pb-3">
                        <p title={game.title} className="truncate text-[13px] md:text-sm min-[120rem]:text-base font-semibold leading-tight">{game.title}</p>
                        <p className="truncate leading-snug text-[11px] md:text-xs min-[120rem]:text-sm opacity-90">{label ? `${label} · ${detail}` : detail}</p>
                    </div>
                )}
            </div>
        </div>
    );
}

/** As big as its place on the banner has room for, from the banner's size and how long the title is. */
function bannerTitleSize(title: string): string {
    if (title.length <= 16) return 'text-3xl md:text-[clamp(1.75rem,min(8.2cqw,15cqh),5rem)]';
    if (title.length <= 32) return 'text-3xl md:text-[clamp(1.6rem,min(6.4cqw,12.5cqh),4rem)]';
    if (title.length <= 48) return 'text-2xl md:text-[clamp(1.4rem,min(5cqw,10cqh),3rem)]';
    return 'text-xl md:text-[clamp(1.25rem,min(4cqw,8.5cqh),2.5rem)]';
}

/** The game's box, as big as it goes, less some room to turn in. */
function BoxFace({ game, cover, banner }: { game: Game; cover: ReturnType<typeof useCover>; banner?: boolean }) {
    const aspect = useBoxAspect(game.genre);
    return (
        <div className="absolute inset-0 [container-type:size]">
            <GameBox
                game={game}
                cover={cover}
                sizes={banner ? '(min-width: 1024px) 420px, 100vw' : '260px'}
                className="absolute inset-0 m-auto"
                style={{ aspectRatio: aspect, width: `min(80cqw, calc(82cqh * ${aspect}))` }}
            >
                {cover.src === null && (
                    <p className={`absolute inset-0 p-[8%] flex items-end font-light leading-tight break-words ${banner ? 'text-2xl' : 'text-[11px]'}`}>{game.title}</p>
                )}
            </GameBox>
        </div>
    );
}
