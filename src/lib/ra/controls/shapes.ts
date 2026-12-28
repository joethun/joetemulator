import { WII_DEVICE } from '@/lib/ra/dolphin/wii-remote';

/**
 * Where each system's buttons are on its real controller, for the controls page.
 * Places are in tiles, across and down from a part's top left corner. The parts
 * of one controller share how far down they are; those with a name are things
 * of their own, like a Nunchuk.
 */

interface Spot {
    /** The button's retropad id, as in schemes.ts. */
    id: number;
    x: number;
    y: number;
    /** What to call it here, when where it is says the rest. */
    name?: string;
}

/** A word in between the buttons. */
interface Mark { text: string; x: number; y: number; w: number; h: number }

/** A handheld's screen, drawn as an outline. */
interface Screen { x: number; y: number; w: number; h: number }

export interface Part {
    spots: Spot[];
    marks: Mark[];
    screens: Screen[];
    name?: string;
    /** Something held in the hand, so it gets an outline. */
    held?: boolean;
}

type Piece = Partial<Part>;

const part = (...pieces: Piece[]): Part => ({
    spots: pieces.flatMap(p => p.spots ?? []),
    marks: pieces.flatMap(p => p.marks ?? []),
    screens: pieces.flatMap(p => p.screens ?? []),
});
const held = (name: string, ...pieces: Piece[]): Part => ({ ...part(...pieces), name, held: true });
const loose = (name: string, ...pieces: Piece[]): Part => ({ ...part(...pieces), name });

const at = (id: number, x: number, y: number, name?: string): Piece => ({ spots: [{ id, x, y, name }] });
const mark = (text: string, x: number, y: number, w = 1, h = 1): Piece => ({ marks: [{ text, x, y, w, h }] });
const screen = (x: number, y: number, w: number, h: number): Piece => ({ screens: [{ x, y, w, h }] });

/** Side by side, each one `rise` higher than the last. */
const row = (ids: number[], x: number, y: number, rise = 0): Piece => ({
    spots: ids.map((id, i) => ({ id, x: x + i * (rise ? 1.1 : 1), y: y - i * rise })),
});
const column = (ids: number[], x: number, y: number): Piece => ({ spots: ids.map((id, i) => ({ id, x, y: y + i })) });

/** Four in a cross, with something in the middle: a button, or what it is. */
type Cross = readonly [up: number, left: number, right: number, down: number];
const cross = ([up, left, right, down]: Cross, x: number, y: number, middle?: number | string): Piece => ({
    spots: [
        { id: up, x: x + 1, y }, { id: left, x, y: y + 1 }, { id: right, x: x + 2, y: y + 1 }, { id: down, x: x + 1, y: y + 2 },
        ...(typeof middle === 'number' ? [{ id: middle, x: x + 1, y: y + 1 }] : []),
    ],
    marks: typeof middle === 'string' ? [{ text: middle, x: x + 1, y: y + 1, w: 1, h: 1 }] : [],
});

const DPAD: Cross = [4, 6, 7, 5];
const LEFT: Cross = [19, 17, 16, 18];
const RIGHT: Cross = [23, 21, 20, 22];
const FACE: Cross = [9, 1, 8, 0];

const dpad = (x: number, y: number) => cross(DPAD, x, y, 'd-pad');

/** A modern pad, with its sticks lower and nearer the middle than the d-pad and the buttons. `clicks` is what pressing them does. */
const twoSticks = (clicks?: [number, number]): Part[] => [
    part(at(12, 1, 0), at(10, 1, 1), dpad(0, 2.2), cross(LEFT, 2.5, 3.75, clicks?.[0] ?? 'stick')),
    part(row([2, 3], 0, 2.9)),
    part(at(13, 3.5, 0), at(11, 3.5, 1), cross(FACE, 2.5, 2.2), cross(RIGHT, 0, 3.75, clicks?.[1] ?? 'stick')),
];

const GAMECUBE: Part[] = [
    part(at(12, 1, 0), cross(LEFT, 0, 1.15, 'stick'), dpad(2.5, 2.9)),
    part(at(3, 0, 2.4)),
    part(
        at(11, 3.4, 0), at(13, 4.5, 0),
        at(1, 3.2, 1.05), at(8, 3.4, 2.15), at(9, 4.5, 1.9), at(0, 2.4, 2.75),
        cross(RIGHT, 0, 2.9, 'c-stick'),
    ),
];

/** Held upright. It has one B, behind the A, which two buttons press here. */
const WII_REMOTE = held('wii remote', dpad(0, 0), row([0, 8, 13], 0, 3.1), row([2, 14, 3], 0, 4.2), column([1, 9], 1, 5.3));
const WII_POINTER = loose('motion', cross(RIGHT, 0, 0, 15), at(11, 1, 3.3));

const WII: Record<number, Part[]> = {
    [WII_DEVICE.REMOTE]: [WII_REMOTE, WII_POINTER],
    [WII_DEVICE.NUNCHUK]: [
        held('nunchuk', column([10, 12], 1, 0), cross(LEFT, 0, 2.2, 'stick')),
        WII_REMOTE,
        WII_POINTER,
    ],
    [WII_DEVICE.SIDEWAYS]: [
        held('wii remote', dpad(0, 0), column([9, 1], 3.25, 1), column([3, 14, 2], 4.6, 0), row([0, 8], 6, 1)),
        loose('stick', cross(LEFT, 0, 0)),
        loose('motion', cross(RIGHT, 0, 0, 11)),
    ],
    [WII_DEVICE.CLASSIC]: [
        part(row([12, 10], 0.5, 0), dpad(0, 1.2), cross(LEFT, 2.5, 2.75, 'stick')),
        part(row([2, 14, 3], 0, 2.2)),
        part(row([11, 13], 3, 0), cross(FACE, 2.5, 1.2), cross(RIGHT, 0, 2.75, 'stick')),
    ],
    [WII_DEVICE.GAMECUBE]: GAMECUBE,
};

const SHAPES: Record<string, Part[]> = {
    nes: [part(dpad(0, 0)), part(row([2, 3], 0, 1.2)), part(row([0, 8], 0, 1.2))],
    gb: [part(dpad(0, 0)), part(row([2, 3], 0, 2.9)), part(row([0, 8], 0, 1.5, 0.7))],
    gba: [
        part(at(10, 1, 0), dpad(0, 1.2), column([3, 2], 2.6, 3.5)),
        part(screen(0, 1.2, 5.5, 3.7)),
        part(at(11, 1.1, 0), row([0, 8], 0, 2.6, 0.6)),
    ],
    snes: [
        part(at(10, 1, 0), dpad(0, 1.2)),
        part(row([2, 3], 0, 2.6)),
        part(at(11, 1, 0), cross(FACE, 0, 1.2)),
    ],
    vb: [
        part(at(10, 1, 0), dpad(0, 1.2), row([2, 3], 2.5, 3.5)),
        part(row([0, 8], 0, 3.5), at(11, 2.5, 0), cross(LEFT, 1.5, 1.2, 'd-pad')),
    ],
    n64: [
        part(at(10, 1, 0), dpad(0, 1.15)),
        // Z is behind the stick.
        part(at(3, 1, 0.9), cross(LEFT, 0, 2.2, 'stick'), at(12, 1, 5.3)),
        part(at(11, 2.75, 0), cross(RIGHT, 1.75, 1.15, 'c'), at(1, 0.35, 2.7), at(0, 1.2, 3.75)),
    ],
    gamecube: GAMECUBE,
    // The microphone is in the hinge.
    melonds: [
        part(at(10, 1, 1.5), dpad(0, 2.7)),
        part(screen(0, 0, 4.2, 2.2), at(14, 1.6, 2.3), screen(0, 3.4, 4.2, 2.6)),
        part(at(11, 1, 1.5), cross(FACE, 0, 2.7), row([2, 3], 0.5, 5.85)),
    ],
    n3ds: [
        part(row([10, 12], 0.5, 0), cross(LEFT, 0, 1.15, 'circle pad'), dpad(0, 4.2)),
        part(screen(0, 0, 5, 2.9), screen(0.6, 3.6, 3.8, 3), at(15, 2, 4.6)),
        part(row([13, 11], 3, 0), cross(RIGHT, 0, 1.15, 'c-stick'), cross(FACE, 2.5, 2.6), row([2, 3], 3, 5.8)),
    ],

    segaMS: [part(dpad(0, 0)), part(row([0, 8], 0, 1))],
    genesis_plus_gx: [part(dpad(0, 0.4)), part(screen(0, 0, 5, 3.6)), part(at(3, 1.1, 0), row([0, 8], 0, 1.7, 0.25))],
    segaMD: [
        part(dpad(0, 1.15)),
        part(at(3, 0, 1.4)),
        part(at(2, 2.2, 0), row([10, 9, 11], 0, 1.55, 0.2), row([1, 0, 8], 0, 2.65, 0.2)),
    ],
    segaSaturn: [
        part(at(12, 1, 0), dpad(0, 1.15)),
        part(at(3, 0, 3)),
        part(at(13, 1.1, 0), row([9, 10, 11], 0, 1.55, 0.2), row([1, 0, 8], 0, 2.65, 0.2)),
    ],
    dreamcast: [
        part(at(12, 1, 0), cross(LEFT, 0, 1.15, 'stick'), dpad(0, 4.2)),
        part(at(3, 0, 6)),
        part(at(13, 1, 0), cross(FACE, 0, 1.15)),
    ],

    psx: twoSticks(),
    ps2: twoSticks([14, 15]),
    psp: [
        part(at(10, 1, 0), dpad(0, 1.15), cross(LEFT, 0, 4.15, 'stick')),
        part(screen(0, 1.15, 6.2, 3.6), row([2, 3], 4.2, 4.95)),
        part(at(11, 1, 0), cross(FACE, 0, 1.15)),
    ],

    // Its switches are on the console.
    atari2600: [
        held('joystick', at(0, 0, 0), cross(DPAD, 0.9, 0.9, 'stick')),
        held(
            'console',
            mark('tv', 0, 0, 1, 0.4), column([14, 15], 0, 0.4),
            mark('difficulty', 1.3, 0, 2, 0.4), at(10, 1.3, 0.4, 'LEFT A'), at(12, 1.3, 1.4, 'LEFT B'), at(11, 2.3, 0.4, 'RIGHT A'), at(13, 2.3, 1.4, 'RIGHT B'),
            row([2, 3], 3.6, 0.9),
        ),
    ],
    atari5200: [part(cross(DPAD, 0, 0, 'stick'), column([0, 8], 3.5, 0.5), row([9, 2, 3], 0, 3.2))],
    atari7800: [
        held('joystick', at(0, 0, 1), cross(DPAD, 1.1, 0, 'stick'), at(8, 4.2, 1)),
        held('console', row([3, 2, 9], 0, 0.4), mark('difficulty', 3.3, 0, 2, 0.4), at(10, 3.3, 0.4, 'LEFT'), at(11, 4.3, 0.4, 'RIGHT')),
    ],
    lynx: [
        part(dpad(0, 0.3)),
        part(screen(0, 0, 5.5, 3.6)),
        part(column([10, 3, 11], 0, 0.3), row([0, 8], 1.3, 2, 0.4)),
    ],
    jaguar: [part(dpad(0, 0)), part(row([2, 3], 0, 1)), part(row([1, 0, 8], 0, 1.2, 0.2))],

    pce: [part(dpad(0, 0)), part(row([2, 3], 0, 1.2)), part(row([0, 8], 0, 1.2))],
    pcfx: [
        part(dpad(0, 0)),
        part(row([12, 13], 0, 0.3), row([2, 3], 0, 1.7)),
        part(row([1, 10, 11], 0, 0.55, 0.2), row([9, 0, 8], 0, 1.65, 0.2)),
    ],
    opera: [part(at(10, 1, 0), dpad(0, 1.15)), part(row([2, 3], 0, 3)), part(at(11, 1.1, 0), row([1, 0, 8], 0, 2.4, 0.2))],
    ngp: [part(cross(DPAD, 0, 0.4, 'stick')), part(screen(0, 0, 5, 3.6)), part(at(3, 1.1, 0), row([0, 8], 0, 1.7, 0.25))],
    // Held on its side. The upper cross is Y, the lower one X.
    ws: [
        part(cross([13, 10, 11, 12], 0, 0, 'y'), cross(DPAD, 0, 3.1, 'x')),
        part(screen(0, 0.4, 6, 4), at(3, 2.5, 4.7)),
        part(row([0, 8], 0, 3.9, 0.4)),
    ],
    coleco: [
        part(
            at(8, 0, 1, 'LEFT'), cross(DPAD, 1.1, 0, 'stick'), at(0, 4.2, 1, 'RIGHT'),
            row([9, 1, 11], 1.1, 3.2), row([10, 13, 12], 1.1, 4.2), row([15, 14], 1.1, 5.2), at(2, 1.1, 6.2), at(3, 3.1, 6.2),
        ),
    ],
    intellivision: [
        held(
            'controller',
            at(0, 0, 0.4, 'TOP'), at(9, 0, 1.6, 'LEFT'), at(8, 4.4, 1.6, 'RIGHT'),
            at(3, 1.2, 0), at(2, 3.2, 2), row([12, 14, 13], 1.2, 3),
            cross(DPAD, 1.2, 4.2, 'disc'),
        ),
        loose('on screen', row([1, 11], 0, 0), row([15, 10], 0, 1)),
    ],
    arcade: [
        part(cross(DPAD, 0, 0, 'stick')),
        part(at(3, 0, 0), at(2, 0, 2)),
        part(row([0, 8, 1], 0, 0.6, 0.1), row([9, 10, 11], 0, 1.7, 0.1)),
    ],
    default: twoSticks([14, 15]),
};

const SAME_AS: Record<string, string> = {
    gbc: 'gb', segaCD: 'segaMD', sega32x: 'segaMD', mame: 'arcade', mame2003_plus: 'arcade',
};

/** The parts of a system's controller from left to right, or of the type of controller where there's a choice of them. */
export const getControllerShape = (core: string, device?: number | null): Part[] => {
    if (core === 'wii') return WII[device ?? WII_DEVICE.NUNCHUK] ?? WII[WII_DEVICE.NUNCHUK];
    return SHAPES[SAME_AS[core] ?? core] ?? SHAPES.default;
};
