'use client';

import { use, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import Image from 'next/image';
import type { Game } from '@/types';
import { boxDrag, boxPointer, STANDING, wasDragged } from '@/lib/box-motion';
import { Boxes3D, difference, edgeColors, getSystemBox, type BoxKind } from '@/lib/boxes';
import { useBoxArt } from '@/lib/box-art';
import { hasCustomCover } from '@/lib/utils';

interface GameBoxProps {
    game: Game;
    /** Its cover, from useCover: null when it has none, undefined while that's still being found out. */
    cover: { src: string | null | undefined; onError: () => void };
    /** How wide it's shown, as next/image's `sizes`. */
    sizes: string;
    /** Give the front the rule that lights up around a tile (see .tile-frame in globals.css). */
    framed?: boolean;
    /** Where it is. On a game's page and in the viewer (BoxViewer.tsx) it also has a back, and dragged,
     *  turns all the way round. In the viewer its scans are as sharp as they come. */
    place?: 'tile' | 'page' | 'view';
    /** When it's clicked, rather than dragged. */
    onClick?: () => void;
    /** Has to give it a position and a size, of the shape useBoxAspect says. With 3D off it has data-flat. */
    className: string;
    style?: CSSProperties;
    /** Drawn on the front, over the cover if there is one. */
    children?: ReactNode;
}

/** A game's box, or with 3D off in the settings, just its cover. */
export function GameBox(props: GameBoxProps) {
    return use(Boxes3D) ? <SolidBox {...props} /> : <FlatCover {...props} />;
}

function FlatCover({ framed, className, style, onClick, ...front }: GameBoxProps) {
    return (
        <div data-flat className={`overflow-hidden select-none ${framed ? 'tile-frame' : ''} ${frontColors(front.cover.src)} ${onClick ? 'cursor-zoom-in' : ''} ${className}`} style={style} onClick={onClick}>
            <Front {...front} />
        </div>
    );
}

const frontColors = (src: string | null | undefined) => (src === null ? 'bg-accent text-on-accent' : 'bg-surface');

/** Every pixel a scan has. */
const FULL_SIZE = '3840px';
/** How many scans to go through for one of the same cover. */
const MAX_TRIES = 6;

/** The cover, and what's drawn over it. In the viewer, a sharper scan of it takes its place, if there is one. */
function Front({ game, cover, place, children, onLoad, ...rest }: Pick<GameBoxProps, 'game' | 'cover' | 'place' | 'sizes' | 'children'> & {
    onLoad?: (image: HTMLImageElement) => void;
}) {
    const viewed = place === 'view';
    const sizes = viewed ? FULL_SIZE : rest.sizes;
    const scans = useBoxArt(game, viewed && cover.src && !hasCustomCover(game) ? 'fronts' : null)?.scans;
    const [loaded, setLoaded] = useState<HTMLImageElement | null>(null);
    /** Which of them it's up to, and whether that's the one. */
    const [{ at, found }, setScan] = useState({ at: 0, found: false });
    const scan = at < MAX_TRIES ? scans?.[at] : undefined;
    const next = () => setScan({ at: at + 1, found: false });
    return (
        <>
            {cover.src && (
                <Image
                    src={cover.src}
                    alt=""
                    fill
                    sizes={sizes}
                    loading="eager"
                    draggable={false}
                    onLoad={e => {
                        onLoad?.(e.currentTarget);
                        if (viewed) setLoaded(e.currentTarget);
                    }}
                    onError={cover.onError}
                    style={{ objectFit: game.coverArtFit || 'cover' }}
                />
            )}
            {scan && loaded && (
                <Image
                    key={scan}
                    src={scan}
                    alt=""
                    fill
                    sizes={FULL_SIZE}
                    draggable={false}
                    onLoad={e => (isSharper(e.currentTarget, loaded) ? setScan({ at, found: true }) : next())}
                    onError={next}
                    className={found ? '' : 'invisible'}
                />
            )}
            {children}
        </>
    );
}

/** Looking more different than this, a scan is of another edition's cover. */
const SAME_COVER = 0.12;

/** Whether a scan is of the same cover, and has more to see. */
const isSharper = (scan: HTMLImageElement, cover: HTMLImageElement) =>
    scan.naturalWidth > cover.naturalWidth * 1.2
    && Math.abs((scan.naturalWidth / scan.naturalHeight) / (cover.naturalWidth / cover.naturalHeight) - 1) < STRETCH
    && difference(scan, cover) < SAME_COVER;

/** The thinnest spine with room for a logo, and for the console's name on two lines.
 *  Thinner ones have the title in type, as many real ones do. */
const WIDE_SPINE = 0.11;

/** A scan of a spine, once it's loaded: its width over its length, and whether it lies on its side. */
interface Scan { src: string; ratio: number; lying: boolean }

/** How much of a jewel case's side its spine takes up. Others are covered from edge to edge. */
const JEWEL_SPINE = 0.86;
const spineWidth = (kind: BoxKind) => (kind.hinge ? JEWEL_SPINE : 1);

/** What a scan says about its box: how thick it is, if it's cardboard, and how much of the spine it covers. */
function fitScan(kind: BoxKind, ratio: number): { depth: number; width: number } {
    if (!kind.shell) return { depth: Math.min(kind.depth * 1.5, Math.max(kind.depth * 0.6, ratio)), width: 1 };
    // In a case it's a strip of paper, as wide as it is. Nearly filling it is a scan cropped a little close.
    const width = (ratio * (1 - 2 * kind.lip)) / (kind.depth * spineWidth(kind));
    return { depth: kind.depth, width: width > 0.8 ? 1 : width };
}

/** Scans are a little off in shape, and stretched to the box. One further off than this is of something else, like a sleeve, and keeps its own. */
const STRETCH = 0.15;

function fitBack({ currentTarget: img }: SyntheticEvent<HTMLImageElement>) {
    const stretch = (img.naturalWidth / img.naturalHeight) / (img.clientWidth / img.clientHeight);
    img.style.objectFit = Math.abs(stretch - 1) > STRETCH ? 'contain' : 'fill';
}

/**
 * A game in its box, in 3D: the cover on the front, and on the spine a scan of
 * the real one, or where there isn't any, one drawn after its system's. It
 * turns with the mouse, or outside the library, a controller's right stick
 * (box-motion.ts), and in the library, not so far that its back shows.
 */
function SolidBox({ game, cover, sizes, framed, place = 'tile', onClick, className, style, children }: GameBoxProps) {
    const kind = getSystemBox(game.genre);
    const { shell, lip, hinge, mark, band, spine } = kind;
    const { src } = cover;
    const art = useBoxArt(game, 'spines');
    const backArt = useBoxArt(game, place === 'tile' ? null : 'backs');
    const [scan, setScan] = useState<Scan | null>(null);
    const [broken, setBroken] = useState<readonly string[]>([]);
    const usable = (...urls: (string | null | undefined)[]) => urls.find(url => url && !broken.includes(url)) ?? null;
    const fail = (url: string) => setBroken(b => [...b, url]);

    const spineSrc = usable(...art?.scans ?? []);
    const backSrc = usable(...backArt?.scans ?? []);
    const backLogo = usable(backArt?.logo);
    const loaded = spineSrc && scan?.src === spineSrc ? scan : null;
    const { depth, width } = loaded ? fitScan(kind, loaded.ratio) : { depth: kind.depth, width: 1 };
    const wide = depth >= WIDE_SPINE;
    const logo = wide ? usable(art?.logo) : null;
    const [edge, setEdge] = useState<[string, string] | null>(null);

    const [paper, ink] = spine
        ?? (src === null ? ['var(--accent-dim)', 'var(--on-accent)'] : edge ?? ['#2a2c31', '#ffffff']);
    const vars = {
        '--box-depth': depth, '--box-lip': lip, '--box-hinge': hinge,
        '--box-spine': spineWidth(kind),
        '--box-shell': shell ?? paper, '--box-paper': paper, '--box-ink': ink,
        '--box-band': band[0], '--box-band-ink': band[1],
        // Type as long as there's room for, up to what fits across.
        '--box-mark': `${(38 / (wide ? Math.max(mark[0].length, mark[1].length) : mark.join(' ').length)).toFixed(1)}cqh`,
        '--box-title': `${(108 / game.title.length).toFixed(1)}cqh`,
    } as CSSProperties;

    return (
        <div
            data-box={place}
            className={`box ${shell ? 'box-shell' : ''} ${place === 'tile' ? '' : 'cursor-grab active:cursor-grabbing'} ${place === 'page' ? 'touch-pan-y' : ''} ${className}`}
            style={{ ...style, ...vars }}
            // Selected along with the page around it, a drag would take its images away.
            onDragStart={e => e.preventDefault()}
            onClick={onClick && (() => { if (!wasDragged()) onClick(); })}
            {...(place === 'tile' ? boxPointer : boxDrag)}
        >
            <div className="box-turn" style={{ transform: STANDING }}>
                <div className="box-side box-right" />
                <div className="box-side box-top" />
                <div className="box-side box-bottom" />
                <div className="box-side box-left" aria-hidden>
                    <div className="box-spine">
                        {spineSrc && (
                            <div
                                className={`box-scan ${loaded ? '' : 'invisible'} ${loaded?.lying ? 'box-scan-lying' : ''}`}
                                style={{ '--scan': width * spineWidth(kind) } as CSSProperties}
                            >
                                <Image
                                    src={spineSrc}
                                    alt=""
                                    fill
                                    // Its length, as it may be lying on its side.
                                    sizes={place === 'view' ? FULL_SIZE : '320px'}
                                    draggable={false}
                                    onLoad={({ currentTarget: { naturalWidth: w, naturalHeight: h } }) =>
                                        setScan({ src: spineSrc, ratio: Math.min(w, h) / Math.max(w, h), lying: w > h })}
                                    onError={() => fail(spineSrc)}
                                />
                            </div>
                        )}
                        {/* Nothing until it's known that there's no scan, rather than one spine turning into another. */}
                        {art && !spineSrc && (
                            <>
                                <p className={`box-mark ${wide && mark[0] ? 'flex-col' : ''}`}>{mark[0] && <span>{mark[0]}</span>}<b>{mark[1]}</b></p>
                                {logo ? (
                                    <div className="box-logo">
                                        <Image src={logo} alt="" fill sizes="256px" draggable={false} onError={() => fail(logo)} style={{ objectFit: 'contain' }} />
                                    </div>
                                ) : <p className="box-title">{game.title}</p>}
                            </>
                        )}
                    </div>
                </div>
                {place !== 'tile' && (
                    <div className="box-back">
                        <div className="box-cover">
                            {backSrc ? (
                                <Image src={backSrc} alt="" fill sizes={place === 'view' ? FULL_SIZE : sizes} draggable={false} onLoad={fitBack} onError={() => fail(backSrc)} />
                            ) : backArt && (backLogo ? (
                                <Image src={backLogo} alt="" fill sizes="256px" draggable={false} onError={() => fail(backLogo)} className="p-[14%]" style={{ objectFit: 'contain' }} />
                            ) : <p className="absolute inset-0 p-[12%] flex items-center justify-center text-center text-xl font-light">{game.title}</p>)}
                        </div>
                    </div>
                )}
                <div className={`box-front ${framed ? 'tile-frame' : ''}`}>
                    {hinge > 0 && <div className="box-hinge" />}
                    <div className={`box-cover ${frontColors(src)}`}>
                        <Front game={game} cover={cover} place={place} sizes={sizes} onLoad={image => { if (!spine) setEdge(edgeColors(image)); }}>
                            {children}
                        </Front>
                    </div>
                </div>
            </div>
        </div>
    );
}
