import type { PointerEvent } from 'react';

/**
 * How the game boxes (GameBox.tsx) turn: toward the mouse while it's over one,
 * swaying a little of their own accord meanwhile, as they also do while a
 * controller is on them, or a first tap has selected them on touch
 * (data-raised). Let go, a box eases back to how it stands.
 *
 * The one on a game's page (data-box="page") holds still under the mouse, and
 * turns all the way round instead, with a drag or a controller's right stick
 * (gamepad/nav.ts), which leave it on the side it's nearest to. So does the one
 * in the viewer (data-box="view"), where sides are straight ahead, to look at.
 * It says so when it's on another one, with a "boxside" event.
 *
 * Writes the transform, and the light on its front and back, straight to the
 * element, so moving never re-renders, and only runs while a box is moving.
 */

/** Which way a box faces, from -1 to 1: right and down are positive, 0 is straight ahead. */
export interface Facing { x: number; y: number }

/** Degrees a box turns, with the mouse at its edge. */
const TURN = { x: 34, y: 20 };
/** How much further than the mouse the right stick tilts one. */
const STICK_REACH = 1.7;
/** Degrees a second the stick turns one round, pushed all the way. Pushed up or down, it's seldom quite straight. */
const SPIN = 220;
const SPIN_FROM = 0.25;
/** Degrees it sways to either side: more by itself than while it's being turned. */
const SWAY = 7;
const SWAY_TURNED = 2;
/** How much bigger one that's being held is. */
const LIFT = 0.05;
/** How fast it gets to where it's going: the share of the way left after a second is e to the minus this. */
const EASE = 9;

/** A side of the box, in degrees it's turned to the right: with the side straight ahead, and as it stands,
 *  a little off that. The front and the back stand so that the spine, between them, shows. */
interface Side { ahead: number; stands: number }
const FRONT: Side = { ahead: 0, stands: 24 };
const SIDES = { front: FRONT, spine: { ahead: 90, stands: 78 }, back: { ahead: 180, stands: 156 } };
export type SideName = keyof typeof SIDES;

const straight = ({ ahead }: Side): Side => ({ ahead, stands: ahead });
const sidesOf = (el: HTMLElement) => (el.dataset.box === 'view' ? Object.values(SIDES).map(straight) : Object.values(SIDES));

/** Whichever of these is nearest to an angle, counting whole turns. */
function nearest(angle: number, sides: Side[]): Side {
    const turn = Math.floor(angle / 360) * 360;
    return [turn - 360, turn, turn + 360]
        .flatMap(t => sides.map(s => ({ ahead: s.ahead + t, stands: s.stands + t })))
        .reduce((a, b) => (Math.abs(b.stands - angle) < Math.abs(a.stands - angle) ? b : a));
}

/** Named in cq units, of the box's own size, so big and small ones look alike. */
const pose = (x: number, y: number, lift: number) =>
    `perspective(560cqmax) scale(${(1 + LIFT * lift).toFixed(4)}) rotateX(${(-y).toFixed(2)}deg) rotateY(${x.toFixed(2)}deg)`;

export const STANDING = pose(FRONT.stands, 0, 0);

interface Box {
    x: number;
    y: number;
    /** 0 to 1: how far it's up off the shelf. */
    lift: number;
    held: boolean;
    facing: Facing | null;
    side: Side;
    /** Being turned round: the angle it's at, and how fast that's changing, from -1 to 1. */
    round: { angle: number; speed: number } | null;
    /** Seconds it has been held, which is where its sway is. */
    time: number;
}

/** Keys are the elements with data-box, whose first child turns. */
const boxes = new WeakMap<HTMLElement, Box>();
/** Those that aren't just standing there. */
const moving = new Set<HTMLElement>();
let raf = 0;
let lastFrame = 0;

const goesRound = (el: HTMLElement) => el.dataset.box !== 'tile';

/** An angle as one from -180 to 180. */
const wrap = (angle: number) => angle - Math.round(angle / 360) * 360;

function step(now: number) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ease = still ? 1 : 1 - Math.exp(-EASE * dt);

    for (const el of moving) {
        const box = boxes.get(el);
        const turning = el.firstElementChild;
        if (!box || !el.isConnected || !(turning instanceof HTMLElement)) { moving.delete(el); continue; }

        if (box.round) box.round.angle += box.round.speed * SPIN * dt;
        let x = box.round?.angle ?? (box.facing ? box.side.ahead + box.facing.x * TURN.x : box.side.stands);
        let y = (box.facing?.y ?? 0) * TURN.y;
        if (box.held && !still && !box.round) {
            box.time += dt;
            const sway = box.facing ? SWAY_TURNED : SWAY;
            x += Math.sin(box.time * 1.5) * sway;
            y += Math.sin(box.time * 1.1) * sway * 0.5;
        }
        const lift = box.held ? 1 : 0;
        box.x += (x - box.x) * ease;
        box.y += (y - box.y) * ease;
        box.lift += (lift - box.lift) * ease;

        if (!box.held && Math.abs(x - box.x) + Math.abs(y - box.y) < 0.05 && box.lift < 0.005) {
            moving.delete(el);
            // Without the whole turns it has made.
            const turns = Math.floor(box.side.ahead / 360) * 360;
            const side = { ahead: box.side.ahead - turns, stands: box.side.stands - turns };
            Object.assign(box, { x: side.stands, y: 0, lift: 0, side });
        }
        turning.style.transform = pose(box.x, box.y, box.lift);
        turning.style.setProperty('--shine', wrap(box.x).toFixed(2));
        turning.style.setProperty('--shine-back', wrap(box.x - 180).toFixed(2));
    }
    raf = moving.size ? requestAnimationFrame(step) : 0;
}

/** Get a box to change. It moves until it's back to standing. */
function wake(el: HTMLElement): Box {
    let box = boxes.get(el);
    if (!box) {
        box = { x: FRONT.stands, y: 0, lift: 0, held: false, facing: null, side: FRONT, round: null, time: 0 };
        boxes.set(el, box);
    }
    moving.add(el);
    if (!raf) {
        lastFrame = performance.now();
        raf = requestAnimationFrame(step);
    }
    return box;
}

/** Leave a box that was being turned round on the side it's nearest to. */
function settle(el: HTMLElement, box: Box) {
    if (!box.round) return;
    box.side = nearest(box.round.angle, sidesOf(el));
    box.round = null;
    el.dispatchEvent(new CustomEvent<SideName>('boxside', { detail: sideOf(el), bubbles: true }));
}

/** The side a box is on. */
export function sideOf(el: HTMLElement | null | undefined): SideName {
    const ahead = Math.abs(wrap((el && boxes.get(el)?.side.ahead) ?? 0));
    return ahead === 180 ? 'back' : ahead === 90 ? 'spine' : 'front';
}

/** Turn a box that goes round to a side. */
export function showSide(el: HTMLElement, name: SideName) {
    const box = wake(el);
    settle(el, box);
    box.side = nearest(box.x, sidesOf(el).filter(s => s.ahead === SIDES[name].ahead));
}

/** Pick a box up and turn it to face a way, or with none, only let it sway. */
export function holdBox(el: HTMLElement, facing: Facing | null) {
    const box = wake(el);
    settle(el, box);
    Object.assign(box, { facing, held: true });
}

/** Turn a box that goes round with a stick, held this far. */
export function steerBox(el: HTMLElement, { x, y }: Facing) {
    const box = wake(el);
    box.round = { angle: box.round?.angle ?? box.x, speed: Math.abs(x) < SPIN_FROM ? 0 : x };
    Object.assign(box, { facing: { x: 0, y: y * STICK_REACH }, held: true });
}

/** Put it back as it stood, or if it goes round, on the side it's on. */
export function dropBox(el: HTMLElement) {
    if (!boxes.has(el)) return;
    const box = wake(el);
    settle(el, box);
    if (!goesRound(el)) box.side = nearest(box.x, [FRONT]);
    Object.assign(box, { facing: null, held: false, time: 0 });
}

// ---------- The mouse, or a finger ----------

const across = (at: number, start: number, size: number) => Math.min(1, Math.max(-1, ((at - start) / size) * 2 - 1));

const follow = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    holdBox(e.currentTarget, { x: across(e.clientX, r.left, r.width), y: across(e.clientY, r.top, r.height) });
};
const leave = ({ currentTarget: el }: PointerEvent<HTMLElement>) => {
    // A finger that scrolled the page from a selected one leaves it selected.
    if (el.dataset.raised) holdBox(el, null);
    else dropBox(el);
};

/** For the element with data-box: it follows the mouse, or a finger. */
export const boxPointer = { onPointerMove: follow, onPointerLeave: leave, onPointerCancel: leave };

/** Moved less than this, in pixels, a press is a click. */
const DRAG_PX = 5;

/** The box being dragged: by which pointer, and where that and the box were to begin with. */
let drag: { el: HTMLElement; id: number; x: number; y: number; angle: number } | null = null;
let dragged = false;

/** Whether the press that just ended moved a box, so it isn't a click. */
export const wasDragged = () => dragged;

/** Let go of the box being dragged. */
export function endDrag() {
    if (drag) dropBox(drag.el);
    drag = null;
}

const letGo = (e: PointerEvent<HTMLElement>) => { if (drag?.id === e.pointerId) endDrag(); };

/** For one that goes round: only a drag moves it. */
export const boxDrag = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0 || drag) return;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        dragged = false;
        drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, angle: boxes.get(el)?.x ?? FRONT.stands };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (drag?.id !== e.pointerId) return;
        const [x, y] = [e.clientX - drag.x, e.clientY - drag.y];
        dragged ||= Math.hypot(x, y) > DRAG_PX;
        if (!dragged) return;
        const { clientWidth, clientHeight } = e.currentTarget;
        // Half a turn for its width, and tilted all the way by half its height.
        const angle = drag.angle + (x / clientWidth) * 180;
        const tilt = Math.min(1, Math.max(-1, (y / clientHeight) * 2));
        Object.assign(wake(e.currentTarget), { round: { angle, speed: 0 }, facing: { x: 0, y: tilt }, held: true });
    },
    onPointerUp: letGo,
    // The page was scrolled with it, say.
    onPointerCancel: letGo,
};
