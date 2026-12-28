'use client';

import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus } from 'lucide-react';
import { GameBox } from '@/components/game/GameBox';
import { BackButton, CircleButton } from '@/components/ui/Button';
import { Pivot } from '@/components/ui/Pivot';
import { getSystemBox, useBoxAspect } from '@/lib/boxes/kinds';
import { endDrag, showSide, type SideName } from '@/lib/boxes/motion';
import type { Cover } from '@/lib/library/custom-art';
import { useSettings } from '@/lib/settings';
import type { Game } from '@/types';

const SIDES = (['front', 'spine', 'back'] as const).map(key => ({ key, label: key }));

const MAX_ZOOM = 6;
/** What a press of a button zooms by, and a double click to. */
const ZOOM_STEP = 1.6;
const CLOSE_UP = 2.5;
/** Pixels an arrow key moves by. */
const ARROW_STEP = 90;
/** How much of the screen the whole box takes up, and how far past its edge there is to go, in pixels. */
const FIT = 0.94;
const MARGIN = 48;

interface Point { x: number; y: number }
/** How it's seen: how much bigger than the whole box fits, and how far that is off the middle. */
interface View extends Point { zoom: number; gliding: boolean }

const WHOLE: View = { zoom: 1, x: 0, y: 0, gliding: true };

const clamp = (v: number, most: number) => Math.min(most, Math.max(-most, v));

/** Zoom about a point on the screen, which stays where it is, and move from there. `shape` is the box's, and of the side that's seen. */
function look(view: View, stage: DOMRect, shape: { box: number; side: number }, { by = 1, at, move = { x: 0, y: 0 }, gliding = true }: {
    by?: number; at?: Point; move?: Point; gliding?: boolean;
}): View {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom * by));
    if (zoom === 1) return { ...WHOLE, gliding };
    const middle = { x: stage.left + stage.width / 2, y: stage.top + stage.height / 2 };
    const from = at ? { x: at.x - middle.x, y: at.y - middle.y } : { x: 0, y: 0 };
    const height = Math.min(stage.width / shape.box, stage.height) * FIT * zoom;
    const grown = zoom / view.zoom;
    const most = (size: number, room: number) => Math.max(0, (size - room) / 2 + MARGIN);
    return {
        zoom,
        x: clamp(from.x - (from.x - view.x) * grown + move.x, most(height * shape.side, stage.width)),
        y: clamp(from.y - (from.y - view.y) * grown + move.y, most(height, stage.height)),
        gliding,
    };
}

interface BoxViewerProps {
    game: Game;
    cover: Cover;
    /** The side to open on. */
    side: SideName;
    isClosing: boolean;
    onClose: () => void;
}

/**
 * A game's box, over the whole screen, to look at closely: each side straight
 * ahead, in the sharpest scan there is. Whole, a drag turns it, as on the
 * game's page. Zoomed in, a drag moves it instead.
 */
export function BoxViewer({ game, cover, side: openOn, isClosing, onClose }: BoxViewerProps) {
    const solid = useSettings().boxes3d;
    const aspect = useBoxAspect(game.genre);
    const [view, setView] = useState(WHOLE);
    const [side, setSide] = useState(openOn);
    const dialog = useRef<HTMLDivElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const box = useRef<HTMLDivElement>(null);
    /** Where the mouse, or each finger, on the stage is. */
    const pointers = useRef(new Map<number, Point>());
    const zoomedIn = view.zoom > 1;
    // A cardboard box can be up to half as thick again as its kind (see fitScan in GameBox.tsx).
    const shape = { box: aspect, side: side === 'spine' ? getSystemBox(game.genre).depth * 1.5 : aspect };

    const change = (how: Parameters<typeof look>[3]) => {
        const rect = stage.current?.getBoundingClientRect();
        if (rect) setView(v => look(v, rect, shape, how));
    };
    const turnTo = (next: SideName) => {
        setSide(next);
        setView(WHOLE);
        if (box.current) showSide(box.current, next);
    };

    const opened = useEffectEvent(() => {
        // Not on a button, which would get a ring around it. A controller goes to the one marked data-autofocus.
        dialog.current?.focus();
        turnTo(openOn);
    });
    const onWheel = useEffectEvent((e: WheelEvent) => {
        e.preventDefault();
        // A trackpad's pinch comes as this too, in smaller steps, with ctrlKey.
        const pixels = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 33 : e.deltaY;
        change({ by: Math.exp(-pixels * (e.ctrlKey ? 0.01 : 0.002)), at: { x: e.clientX, y: e.clientY } });
    });
    const onPadPan = useEffectEvent((e: Event) => {
        const { x, y } = (e as CustomEvent<Point>).detail;
        change({ move: { x: -x, y: -y }, gliding: false });
    });
    useEffect(() => {
        const el = stage.current;
        if (!el) return;
        const wheel = (e: WheelEvent) => onWheel(e);
        const pan = (e: Event) => onPadPan(e);
        const turned = (e: Event) => setSide((e as CustomEvent<SideName>).detail);
        // Not onWheel: React's can't stop the page behind from scrolling.
        el.addEventListener('wheel', wheel, { passive: false });
        el.addEventListener('padpan', pan);
        el.addEventListener('boxside', turned);
        opened();
        return () => {
            el.removeEventListener('wheel', wheel);
            el.removeEventListener('padpan', pan);
            el.removeEventListener('boxside', turned);
        };
    }, []);

    const onPointerDown = (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2) endDrag();
        if (zoomedIn) e.currentTarget.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent<HTMLElement>) => {
        const was = pointers.current.get(e.pointerId);
        if (!was) return;
        const now = { x: e.clientX, y: e.clientY };
        const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
        pointers.current.set(e.pointerId, now);
        const move = { x: now.x - was.x, y: now.y - was.y };
        if (other) {
            const apart = (p: Point) => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
            change({
                by: apart(now) / apart(was),
                at: { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 },
                move: { x: move.x / 2, y: move.y / 2 },
                gliding: false,
            });
        } else if (zoomedIn) change({ move, gliding: false });
    };
    const onPointerEnd = (e: PointerEvent<HTMLElement>) => { pointers.current.delete(e.pointerId); };

    const onKeyDown = (e: KeyboardEvent) => {
        const arrow = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
        if (e.key === 'Escape') onClose();
        else if (e.key === '+' || e.key === '=') change({ by: ZOOM_STEP });
        else if (e.key === '-') change({ by: 1 / ZOOM_STEP });
        else if (e.key === '0') setView(WHOLE);
        else if (arrow && zoomedIn) change({ move: { x: arrow[0] * ARROW_STEP, y: arrow[1] * ARROW_STEP } });
        else return;
        e.preventDefault();
        e.stopPropagation();
    };

    const zoomButtons = (
        <>
            <CircleButton icon={Minus} label="Zoom out" title="Zoom out" data-pad-a="zoom out" onClick={() => change({ by: 1 / ZOOM_STEP })} className="w-11 h-11" />
            <CircleButton icon={Plus} label="Zoom in" title="Zoom in" data-pad-a="zoom in" data-autofocus onClick={() => change({ by: ZOOM_STEP })} className="w-11 h-11" />
        </>
    );

    return createPortal(
        <div
            ref={dialog}
            role="dialog"
            tabIndex={-1}
            aria-modal="true"
            aria-label={`${game.title} box`}
            data-closing={isClosing || undefined}
            data-pad-back="close"
            onKeyDown={onKeyDown}
            className="fixed inset-0 z-[52] flex flex-col bg-page text-fg select-none focus:outline-none"
            style={{ animation: isClosing ? 'fadeOut 0.2s ease-out forwards' : 'fadeIn 0.2s ease-out both' }}
        >
            {/* Laid out as the header of the game's page (GamePage.tsx), which this opens over: the back button
                stays where it was, and the sides start where the title did. */}
            <header className="shrink-0 px-5 md:px-12 pt-5 md:pt-8 pb-4 md:pb-6">
                <div className="md:mt-2.5 h-11 flex items-center gap-4 md:gap-6">
                    <BackButton label="Close" onClick={onClose} className="w-11 h-11" />
                    {solid && <Pivot size="title" items={SIDES} active={side} onSelect={turnTo} ariaLabel="Sides of the box" />}
                    <div className="hidden md:flex gap-4 ml-auto">{zoomButtons}</div>
                </div>
            </header>

            <div
                ref={stage}
                data-box-near
                data-pad-pan={zoomedIn || undefined}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerEnd}
                onPointerCancel={onPointerEnd}
                onDoubleClick={e => (zoomedIn ? setView(WHOLE) : change({ by: CLOSE_UP, at: { x: e.clientX, y: e.clientY } }))}
                className={`relative flex-1 min-h-0 overflow-hidden touch-none [container-type:size] ${zoomedIn ? 'cursor-grab active:cursor-grabbing' : ''}`}
            >
                {/* Its real size changes, rather than its scale, so it's drawn as sharp as it can be. */}
                <div
                    className={`absolute left-1/2 top-1/2 ${view.gliding ? 'transition-[width,translate] duration-200 ease-out motion-reduce:transition-none' : ''}`}
                    style={{
                        aspectRatio: aspect,
                        width: `calc(min(100cqw, 100cqh * ${aspect}) * ${FIT * view.zoom})`,
                        translate: `calc(-50% + ${view.x}px) calc(-50% + ${view.y}px)`,
                    }}
                >
                    {/* Zoomed in, the stage takes the drag. */}
                    <GameBox ref={box} place="view" game={game} cover={cover} sizes="100vw" className={`absolute inset-0 ${zoomedIn ? 'pointer-events-none' : ''}`}>
                        {cover.src === null && <p className="absolute inset-0 p-[8%] flex items-end text-4xl md:text-6xl font-light leading-tight break-words">{game.title}</p>}
                    </GameBox>
                </div>
            </div>

            {/* No room for them up there on a phone. */}
            <div className="md:hidden shrink-0 flex justify-center gap-6 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{zoomButtons}</div>
        </div>,
        document.body,
    );
}
