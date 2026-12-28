'use client';

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref, type SyntheticEvent } from 'react';
import Image from 'next/image';
import { useBoxArt } from '@/lib/boxes/art';
import { asBlock, difference, edgeColors, getSystemBox, type BoxKind } from '@/lib/boxes/kinds';
import { boxDrag, boxPointer, dropBox, holdBox, STANDING, wasDragged } from '@/lib/boxes/motion';
import { useCover, type Cover } from '@/lib/library/custom-art';
import { hasCustomCover } from '@/lib/library/game';
import { useSettings } from '@/lib/settings';
import type { Game } from '@/types';

interface GameBoxProps {
    /** The element boxes/motion.ts goes by. None with 3D off. */
    ref?: Ref<HTMLDivElement>;
    game: Game;
    cover: Cover;
    /** How wide it's shown, as next/image's `sizes`. */
    sizes: string;
    /** With 3D off, give the cover the rule that lights up around a tile (see .tile-frame in globals.css). */
    framed?: boolean;
    /** In 3D, keep it picked up, as it is while a controller is on it. */
    raised?: boolean;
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
    return useSettings().boxes3d ? <SolidBox {...props} /> : <FlatCover {...props} />;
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
    && !isOff((scan.naturalWidth / scan.naturalHeight) / (cover.naturalWidth / cover.naturalHeight))
    && difference(scan, cover) < SAME_COVER;

/** The thinnest spine with room for a logo, and for the console's name on two lines.
 *  Thinner ones have the title in type, as many real ones do. */
const WIDE_SPINE = 0.11;

/** A scan of a spine, once it's loaded: its width over its length, and whether it lies on its side. */
interface Scan { src: string; ratio: number; lying: boolean }

/** About how long scans of spines get, in pixels. Only a few have more. */
const SPINE_LENGTH = 2160;

/**
 * How wide to ask for the scan of a spine in the viewer, with all it has to see. That goes by its shape: Netlify,
 * which sizes the images, refuses one that would come out at over 67 million pixels, even though it never makes one
 * bigger than it is. At FULL_SIZE's width, one that stands up would be 50,000 pixels tall.
 */
const sharpSpine = ({ ratio, lying }: Scan) => `${Math.ceil(SPINE_LENGTH * (lying ? 1 : ratio))}px`;

/** How much of a jewel case's side its spine takes up. Others are covered from edge to edge. */
const JEWEL_SPINE = 0.86;
const spineWidth = (kind: BoxKind) => (kind.hinge ? JEWEL_SPINE : 1);

/** What a scan says about its box: how thick it is, if it's cardboard, and how much of the spine it covers.
 *  `stretch` is how much too wide it is for that. */
function fitScan(kind: BoxKind, ratio: number): { depth: number; width: number; stretch: number } {
    if (!kind.shell) {
        const depth = Math.min(kind.depth * 1.5, Math.max(kind.depth * 0.6, ratio));
        return { depth, width: 1, stretch: ratio / depth };
    }
    // In a case it's a strip of paper, as wide as it is. Nearly filling it is a scan cropped a little close.
    const width = (ratio * (1 - 2 * kind.lip)) / (kind.depth * spineWidth(kind));
    return width > 0.8 ? { depth: kind.depth, width: 1, stretch: width } : { depth: kind.depth, width, stretch: 1 };
}

/** Scans are a little off in shape, and stretched to the box. One further off than this is of something else, like a sleeve, and keeps its own. */
const STRETCH = 0.15;
const isOff = (stretch: number) => Math.abs(stretch - 1) > STRETCH;

/** The user's own image can be of any shape, and covers its side, as their cover does the front. */
function fitBack({ currentTarget: img }: SyntheticEvent<HTMLImageElement>, own: boolean) {
    const stretch = (img.naturalWidth / img.naturalHeight) / (img.clientWidth / img.clientHeight);
    img.style.objectFit = isOff(stretch) ? (own ? 'cover' : 'contain') : 'fill';
}

/**
 * A game in its box, in 3D: the cover on the front, and on the spine the user's
 * own image, or a scan of the real one, or where there isn't any, one drawn
 * after its system's. It turns with the mouse, or outside the library, a
 * controller's right stick (boxes/motion.ts), and in the library, not so far that
 * its back shows.
 *
 * Without a cover it's a plain block, with only what the user put on it.
 *
 * The front comes first: until it's there, the box is a blank one, rather than
 * one with a spine and nothing on the front.
 */
function SolidBox({ ref: outerRef, game, cover, sizes, raised, place = 'tile', onClick, className, style, children }: GameBoxProps) {
    const { src } = cover;
    const kind = src === null ? asBlock(getSystemBox(game.genre)) : getSystemBox(game.genre);
    const { shell, lip, hinge, mark, band, spine } = kind;
    const ownSpine = useCover(game.spineArt);
    const ownBack = useCover(place === 'tile' ? undefined : game.backArt);
    // Not while its cover is still being looked up either, as that says which edition's sides go with it.
    const art = useBoxArt(game, src && ownSpine.src === null ? 'spines' : null);
    const backArt = useBoxArt(game, src && ownBack.src === null && place !== 'tile' ? 'backs' : null);
    /** The cover that has loaded. */
    const [shown, setShown] = useState<string | null>(null);
    const ready = src === null || src === shown;
    const print = ready ? '' : 'invisible';
    const [scan, setScan] = useState<Scan | null>(null);
    const [broken, setBroken] = useState<readonly string[]>([]);
    const usable = (...urls: (string | null | undefined)[]) => urls.find(url => url && !broken.includes(url)) ?? null;
    const fail = (url: string) => setBroken(b => [...b, url]);

    const spineSrc = ownSpine.src ?? usable(...art?.scans ?? []);
    const backSrc = ownBack.src ?? usable(...backArt?.scans ?? []);
    const backLogo = usable(backArt?.logo);
    const loaded = spineSrc && scan?.src === spineSrc ? scan : null;
    const { depth, width, stretch } = ready && loaded ? fitScan(kind, loaded.ratio) : { depth: kind.depth, width: 1, stretch: 1 };
    const wide = depth >= WIDE_SPINE;
    const logo = wide ? usable(art?.logo) : null;
    const [edge, setEdge] = useState<[string, string] | null>(null);

    const ref = useRef<HTMLDivElement>(null);
    useImperativeHandle(outerRef, () => ref.current!, []);
    useEffect(() => {
        const el = ref.current;
        if (!raised || !el) return;
        holdBox(el, null);
        return () => dropBox(el);
    }, [raised]);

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
            ref={ref}
            data-box={place}
            data-raised={raised || undefined}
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
                    <div className={`box-spine ${print}`}>
                        {spineSrc && (
                            <div
                                className={`box-scan ${loaded ? '' : 'invisible'} ${loaded?.lying ? 'box-scan-lying' : ''}`}
                                style={{ '--scan': width * spineWidth(kind) } as CSSProperties}
                            >
                                <Image
                                    src={spineSrc}
                                    alt=""
                                    fill
                                    // Its length, as it may be lying on its side. In the viewer, a sharper one takes its place.
                                    sizes={place === 'view' && loaded ? sharpSpine(loaded) : '320px'}
                                    fetchPriority="low"
                                    draggable={false}
                                    onLoad={({ currentTarget: { naturalWidth: w, naturalHeight: h } }) => {
                                        // Not again for the sharper one, whose size goes by this.
                                        if (!loaded) setScan({ src: spineSrc, ratio: Math.min(w, h) / Math.max(w, h), lying: w > h });
                                    }}
                                    onError={ownSpine.src ? ownSpine.onError : () => fail(spineSrc)}
                                    style={{ objectFit: ownSpine.src && isOff(stretch) ? 'cover' : 'fill' }}
                                />
                            </div>
                        )}
                        {/* Nothing until it's known that there's no scan, rather than one spine turning into another. */}
                        {art && !spineSrc && (
                            <>
                                <p className={`box-mark ${wide && mark[0] ? 'flex-col' : ''}`}>{mark[0] && <span>{mark[0]}</span>}<b>{mark[1]}</b></p>
                                {logo ? (
                                    <div className="box-logo">
                                        <Image src={logo} alt="" fill sizes="256px" fetchPriority="low" draggable={false} onError={() => fail(logo)} style={{ objectFit: 'contain' }} />
                                    </div>
                                ) : <p className="box-title">{game.title}</p>}
                            </>
                        )}
                    </div>
                </div>
                {place !== 'tile' && (
                    <div className="box-back">
                        <div className={`box-cover ${print}`}>
                            {backSrc ? (
                                <Image src={backSrc} alt="" fill sizes={place === 'view' ? FULL_SIZE : sizes} fetchPriority="low" draggable={false} onLoad={e => fitBack(e, !!ownBack.src)} onError={ownBack.src ? ownBack.onError : () => fail(backSrc)} />
                            ) : backArt && (backLogo ? (
                                <Image src={backLogo} alt="" fill sizes="256px" fetchPriority="low" draggable={false} onError={() => fail(backLogo)} className="p-[14%]" style={{ objectFit: 'contain' }} />
                            ) : <p className="absolute inset-0 p-[12%] flex items-center justify-center text-center text-xl font-light">{game.title}</p>)}
                        </div>
                    </div>
                )}
                <div className="box-front">
                    {hinge > 0 && <div className="box-hinge" />}
                    <div className={`box-cover ${frontColors(src)}`}>
                        <Front
                            game={game}
                            cover={cover}
                            place={place}
                            sizes={sizes}
                            onLoad={image => {
                                setShown(src ?? null);
                                if (!spine) setEdge(edgeColors(image));
                            }}
                        >
                            {children}
                        </Front>
                    </div>
                </div>
            </div>
        </div>
    );
}
