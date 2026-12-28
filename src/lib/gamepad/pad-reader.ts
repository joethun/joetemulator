import { isPressed, type PadView } from '@/lib/gamepad/layout';
import type { Dir } from '@/lib/gamepad/scroll';

export const BTN = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8, start: 9 } as const;
export type Button = keyof typeof BTN;
const DPAD: [number, Dir][] = [[12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];

/** Holding a direction (or a trigger that pages) repeats it: after this long… */
const REPEAT_DELAY_MS = 380;
/** …this often, and after a few repeats, faster. */
const REPEAT_MS = 110;
const REPEAT_FAST_MS = 60;
const FAST_AFTER = 6;
/** The left stick counts as a direction past STICK_ON and lets go under STICK_OFF. */
const STICK_ON = 0.55;
const STICK_OFF = 0.35;

/** Which button labels to show, from the pad's maker. */
export type GlyphStyle = 'xbox' | 'ps' | 'nintendo';

function glyphStyle(id: string): GlyphStyle {
    // Xbox first: its pads are also called "Wireless Controller", as DualShock 4s are.
    if (/045e|xbox|xinput/i.test(id)) return 'xbox';
    if (/054c|playstation|dualsense|dualshock|wireless controller/i.test(id)) return 'ps';
    if (/057e|nintendo|switch|pro controller|joy-?con/i.test(id)) return 'nintendo';
    return 'xbox';
}

type Point = [x: number, y: number];
const further = (a: Point, b: Point): Point => (Math.hypot(...b) > Math.hypot(...a) ? b : a);

/** What a frame's input comes to, every pad taken as one. */
export interface PadInput {
    /** A button that has just gone down. */
    pressed: (button: Button) => boolean;
    /** Any has. */
    anyPressed: boolean;
    /** The direction held, on the d-pad or else the left stick. */
    dir: Dir | null;
    /** The trigger held, to page up or down, when no direction is. */
    page: 'up' | 'down' | null;
    /** What's held acts now: it has just been pressed, or repeats. */
    fire: boolean;
    rightStick: Point;
}

/** Reads pads frame by frame, and remembers what it takes to tell a press from a button that's held. */
export class PadReader {
    glyphs: GlyphStyle = 'xbox';
    private buttons = new Set<number>();
    private held: string | null = null;
    private stickDir: Dir | null = null;
    private nextRepeat = 0;
    private repeats = 0;

    read(pads: PadView[], now: number): PadInput {
        const buttons = new Set<number>();
        let left: Point = [0, 0];
        let right: Point = [0, 0];
        let used: PadView | null = null;
        for (const pad of pads) {
            for (let i = 0; i < pad.buttons.length; i++) {
                if (!isPressed(pad, i)) continue;
                buttons.add(i);
                if (!this.buttons.has(i)) used = pad;
            }
            const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
            left = further(left, [lx, ly]);
            // On a raw pad that couldn't be translated, axes 2 and 3 can be triggers resting at -1.
            if (pad.mapping === 'standard') right = further(right, [rx, ry]);
            if (Math.max(Math.abs(lx), Math.abs(ly)) > STICK_ON) used ??= pad;
        }
        const fresh = new Set([...buttons].filter(i => !this.buttons.has(i)));
        this.buttons = buttons;
        if (used) this.glyphs = glyphStyle(used.id);

        const stick = this.readStick(left);
        const dir = DPAD.find(([i]) => buttons.has(i))?.[1] ?? stick;
        const page = dir ? null : buttons.has(BTN.lt) ? 'up' : buttons.has(BTN.rt) ? 'down' : null;
        return {
            pressed: button => fresh.has(BTN[button]),
            anyPressed: fresh.size > 0,
            dir, page,
            fire: this.repeat(dir ?? (page && `page-${page}`), now),
            rightStick: right,
        };
    }

    /** Have what's held wait a moment before it does anything more. */
    holdOff(now: number): void { this.nextRepeat = now + REPEAT_DELAY_MS; }

    /** The pads are gone. */
    reset(): void {
        this.buttons.clear();
        this.held = null;
    }

    private readStick([x, y]: Point): Dir | null {
        if (Math.max(Math.abs(x), Math.abs(y)) < (this.stickDir ? STICK_OFF : STICK_ON)) this.stickDir = null;
        else this.stickDir = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
        return this.stickDir;
    }

    private repeat(held: string | null, now: number): boolean {
        if (held !== this.held) {
            this.held = held;
            this.repeats = 0;
            this.holdOff(now);
            return held !== null;
        }
        if (!held || now < this.nextRepeat) return false;
        this.repeats++;
        this.nextRepeat = now + (this.repeats > FAST_AFTER ? REPEAT_FAST_MS : REPEAT_MS);
        return true;
    }
}
