import { WII_DEVICE } from '@/lib/ra/wii-remote';

interface ButtonDef {
    id: number;
    label: string;
    /** Overrides the default ID-range grouping in the controls UI. */
    group?: string;
}

const b = (id: number, label: string, group?: string): ButtonDef => ({ id, label, group });

const DPAD: ButtonDef[] = [b(4, 'UP'), b(5, 'DOWN'), b(6, 'LEFT'), b(7, 'RIGHT')];

// FBNeo / MAME share the standard libretro arcade layout: six action buttons on
// the retropad face/shoulders, START, and Coin (mapped to SELECT) shown as a
// stand-alone "Insert Coin" under the Other section.
const ARCADE: ButtonDef[] = [
    b(0, 'BUTTON 1'), b(8, 'BUTTON 2'), b(1, 'BUTTON 3'),
    b(9, 'BUTTON 4'), b(10, 'BUTTON 5'), b(11, 'BUTTON 6'),
    b(3, 'START'),
    ...DPAD,
    b(2, 'INSERT COIN', 'Other'),
];

const LEFT_STICK: ButtonDef[] = [b(19, 'STICK UP'), b(18, 'STICK DOWN'), b(17, 'STICK LEFT'), b(16, 'STICK RIGHT')];
const POINTER: ButtonDef[] = [b(23, 'POINTER UP'), b(22, 'POINTER DOWN'), b(21, 'POINTER LEFT'), b(20, 'POINTER RIGHT')];
const TWO_STICKS: ButtonDef[] = [
    b(19, 'L STICK UP'), b(18, 'L STICK DOWN'), b(17, 'L STICK LEFT'), b(16, 'L STICK RIGHT'),
    b(23, 'R STICK UP'), b(22, 'R STICK DOWN'), b(21, 'R STICK LEFT'), b(20, 'R STICK RIGHT'),
];

/** What both PlayStation controllers have besides their sticks. */
const PLAYSTATION: ButtonDef[] = [
    b(9, 'TRIANGLE'), b(1, 'SQUARE'), b(0, 'CROSS'), b(8, 'CIRCLE'),
    b(2, 'SELECT'), b(3, 'START'),
    ...DPAD,
    b(10, 'L1'), b(11, 'R1'), b(12, 'L2'), b(13, 'R2'),
];

const WII_REMOTE: ButtonDef[] = [
    b(8, 'A'), b(0, 'B'), b(13, 'B (TRIGGER)'), b(1, '1'), b(9, '2'),
    b(2, 'MINUS'), b(3, 'PLUS'), b(14, 'HOME'), b(11, 'SHAKE'), b(15, 'CENTER POINTER'),
    ...DPAD, ...POINTER,
];

const WII_NUNCHUK: ButtonDef[] = [...WII_REMOTE, b(10, 'C'), b(12, 'Z'), ...LEFT_STICK];

const GAMECUBE: ButtonDef[] = [
    b(8, 'A'), b(0, 'B'), b(9, 'X'), b(1, 'Y'), b(11, 'Z'), b(3, 'START'),
    b(12, 'L'), b(13, 'R'),
    b(4, 'D-PAD UP'), b(5, 'D-PAD DOWN'), b(6, 'D-PAD LEFT'), b(7, 'D-PAD RIGHT'),
    ...LEFT_STICK,
    b(23, 'C-STICK UP'), b(22, 'C-STICK DOWN'), b(21, 'C-STICK LEFT'), b(20, 'C-STICK RIGHT'),
];

/** Systems whose buttons depend on the type of controller, by its device id. */
const DEVICE_SCHEMES: Record<string, Record<number, ButtonDef[]>> = {
    // See wii-remote.ts.
    wii: {
        [WII_DEVICE.REMOTE]: WII_REMOTE,
        [WII_DEVICE.NUNCHUK]: WII_NUNCHUK,
        [WII_DEVICE.SIDEWAYS]: [
            b(8, '2'), b(0, '1'), b(9, 'A'), b(1, 'B'),
            b(2, 'MINUS'), b(3, 'PLUS'), b(14, 'HOME'), b(11, 'SHAKE'),
            ...DPAD, ...LEFT_STICK,
            b(23, 'TILT UP'), b(22, 'TILT DOWN'), b(21, 'TILT LEFT'), b(20, 'TILT RIGHT'),
        ],
        [WII_DEVICE.CLASSIC]: [
            b(8, 'A'), b(0, 'B'), b(9, 'X'), b(1, 'Y'),
            b(2, 'MINUS'), b(3, 'PLUS'), b(14, 'HOME'),
            b(12, 'L'), b(13, 'R'), b(10, 'ZL'), b(11, 'ZR'),
            ...DPAD, ...TWO_STICKS,
        ],
        [WII_DEVICE.GAMECUBE]: GAMECUBE,
    },
};

const SCHEMES: Record<string, ButtonDef[]> = {
    gb: [
        b(8, 'A'), b(0, 'B'), b(2, 'SELECT'), b(3, 'START'),
        ...DPAD,
    ],
    snes: [
        b(8, 'A'), b(0, 'B'), b(9, 'X'), b(1, 'Y'),
        b(2, 'SELECT'), b(3, 'START'),
        ...DPAD,
        b(10, 'L'), b(11, 'R'),
    ],
    n64: [
        b(0, 'A'), b(1, 'B'), b(3, 'START'),
        b(4, 'D-PAD UP'), b(5, 'D-PAD DOWN'), b(6, 'D-PAD LEFT'), b(7, 'D-PAD RIGHT'),
        b(10, 'L'), b(11, 'R'), b(12, 'Z'),
        b(19, 'STICK UP'), b(18, 'STICK DOWN'), b(17, 'STICK LEFT'), b(16, 'STICK RIGHT'),
        b(23, 'C-PAD UP'), b(22, 'C-PAD DOWN'), b(21, 'C-PAD LEFT'), b(20, 'C-PAD RIGHT'),
    ],
    gamecube: GAMECUBE,
    wii: WII_NUNCHUK,
    gba: [
        b(8, 'A'), b(0, 'B'), b(10, 'L'), b(11, 'R'),
        b(2, 'SELECT'), b(3, 'START'),
        ...DPAD,
    ],
    melonds: [
        b(8, 'A'), b(0, 'B'), b(9, 'X'), b(1, 'Y'),
        b(2, 'SELECT'), b(3, 'START'),
        ...DPAD,
        b(10, 'L'), b(11, 'R'), b(14, 'Microphone', 'Other'),
    ],
    n3ds: [
        b(8, 'A'), b(0, 'B'), b(9, 'X'), b(1, 'Y'),
        b(2, 'SELECT'), b(3, 'START'),
        ...DPAD,
        b(10, 'L'), b(11, 'R'), b(12, 'ZL'), b(13, 'ZR'),
        b(19, 'CIRCLE PAD UP'), b(18, 'CIRCLE PAD DOWN'), b(17, 'CIRCLE PAD LEFT'), b(16, 'CIRCLE PAD RIGHT'),
        // The core moves its touch cursor with the C-stick too. L3 is left out, as it's both the
        // Home button and swaps the screens, which clicking the stick by accident shouldn't do.
        b(23, 'C-STICK UP'), b(22, 'C-STICK DOWN'), b(21, 'C-STICK LEFT'), b(20, 'C-STICK RIGHT'),
        b(15, 'TOUCH AT CURSOR', 'Other'),
    ],
    vb: [
        b(8, 'A'), b(0, 'B'), b(10, 'L'), b(11, 'R'),
        b(2, 'SELECT'), b(3, 'START'),
        b(4, 'LEFT D-PAD UP'), b(5, 'LEFT D-PAD DOWN'), b(6, 'LEFT D-PAD LEFT'), b(7, 'LEFT D-PAD RIGHT'),
        b(19, 'RIGHT D-PAD UP'), b(18, 'RIGHT D-PAD DOWN'), b(17, 'RIGHT D-PAD LEFT'), b(16, 'RIGHT D-PAD RIGHT'),
    ],
    segaMD: [
        b(1, 'A'), b(0, 'B'), b(8, 'C'), b(10, 'X'), b(9, 'Y'), b(11, 'Z'),
        b(3, 'START'), b(2, 'MODE'),
        ...DPAD,
    ],
    segaMS: [
        b(0, 'BUTTON 1 / START'), b(8, 'BUTTON 2'),
        ...DPAD,
    ],
    genesis_plus_gx: [
        b(0, 'BUTTON 1'), b(8, 'BUTTON 2'), b(3, 'START'),
        ...DPAD,
    ],
    segaSaturn: [
        b(1, 'A'), b(0, 'B'), b(8, 'C'), b(9, 'X'), b(10, 'Y'), b(11, 'Z'),
        b(12, 'L'), b(13, 'R'), b(3, 'START'),
        ...DPAD,
    ],
    opera: [
        b(1, 'A'), b(0, 'B'), b(8, 'C'), b(10, 'L'), b(11, 'R'),
        b(2, 'X'), b(3, 'P'),
        ...DPAD,
    ],
    atari2600: [
        b(0, 'FIRE'), b(2, 'SELECT'), b(3, 'RESET'),
        ...DPAD,
        b(10, 'LEFT DIFFICULTY A', 'Other'), b(12, 'LEFT DIFFICULTY B', 'Other'),
        b(11, 'RIGHT DIFFICULTY A', 'Other'), b(13, 'RIGHT DIFFICULTY B', 'Other'),
        b(14, 'COLOR', 'Other'), b(15, 'B/W', 'Other'),
    ],
    atari5200: [
        b(0, 'FIRE'), b(2, 'PAUSE'), b(3, 'RESET'),
        ...DPAD,
        b(8, 'FIRE 2'), b(9, 'START'),
    ],
    atari7800: [
        b(0, 'BUTTON 1'), b(8, 'BUTTON 2'),
        b(2, 'SELECT'), b(3, 'PAUSE'), b(9, 'RESET'),
        ...DPAD,
        b(10, 'LEFT DIFFICULTY', 'Other'), b(11, 'RIGHT DIFFICULTY', 'Other'),
    ],
    lynx: [
        b(8, 'A'), b(0, 'B'), b(10, 'OPTION 1'), b(11, 'OPTION 2'),
        b(3, 'START'),
        ...DPAD,
    ],
    jaguar: [
        b(8, 'A'), b(0, 'B'), b(1, 'C'), b(2, 'PAUSE'), b(3, 'OPTION'),
        ...DPAD,
    ],
    pce: [
        b(8, 'I'), b(0, 'II'), b(2, 'SELECT'), b(3, 'RUN'),
        ...DPAD,
    ],
    pcfx: [
        b(8, 'I'), b(0, 'II'), b(9, 'III'), b(1, 'IV'), b(10, 'V'), b(11, 'VI'),
        b(3, 'RUN'), b(2, 'SELECT'),
        b(12, 'MODE1'), b(13, 'MODE2'),
        ...DPAD,
    ],
    ngp: [
        b(0, 'A'), b(8, 'B'), b(3, 'OPTION'),
        ...DPAD,
    ],
    ws: [
        b(8, 'A'), b(0, 'B'), b(3, 'START'),
        b(4, 'X UP'), b(5, 'X DOWN'), b(6, 'X LEFT'), b(7, 'X RIGHT'),
        b(13, 'Y UP'), b(12, 'Y DOWN'), b(10, 'Y LEFT'), b(11, 'Y RIGHT'),
    ],
    coleco: [
        b(8, 'LEFT BUTTON'), b(0, 'RIGHT BUTTON'),
        b(9, '1', 'Other'), b(1, '2', 'Other'), b(11, '3', 'Other'), b(10, '4', 'Other'),
        b(13, '5', 'Other'), b(12, '6', 'Other'), b(15, '7', 'Other'), b(14, '8', 'Other'),
        b(2, '*', 'Other'), b(3, '#', 'Other'),
        ...DPAD,
    ],
    intellivision: [
        b(0, 'TOP ACTION'), b(8, 'RIGHT ACTION'), b(9, 'LEFT ACTION'),
        b(1, 'NUMBER KEYPAD', 'Other'), b(11, 'MINI-KEYPAD', 'Other'), b(10, 'MUTE AUDIO', 'Other'),
        b(3, '1', 'Other'), b(2, '9', 'Other'), b(12, 'CLEAR', 'Other'), b(13, 'ENTER', 'Other'),
        b(14, '0', 'Other'), b(15, 'LAST KEYPAD', 'Other'),
        ...DPAD,
    ],
    psp: [
        b(9, 'TRIANGLE'), b(1, 'SQUARE'), b(0, 'CROSS'), b(8, 'CIRCLE'),
        b(2, 'SELECT'), b(3, 'START'),
        ...DPAD,
        b(10, 'L'), b(11, 'R'),
        b(19, 'STICK UP'), b(18, 'STICK DOWN'), b(17, 'STICK LEFT'), b(16, 'STICK RIGHT'),
    ],
    psx: [...PLAYSTATION, ...TWO_STICKS],
    ps2: [...PLAYSTATION, b(14, 'L3'), b(15, 'R3'), ...TWO_STICKS],
    arcade: ARCADE,
    mame: ARCADE,
    default: [
        b(8, 'A'), b(0, 'B'), b(9, 'X'), b(1, 'Y'),
        b(2, 'SELECT'), b(3, 'START'),
        ...DPAD,
        b(10, 'L'), b(11, 'R'), b(12, 'L2'), b(13, 'R2'), b(14, 'L3'), b(15, 'R3'),
        b(16, 'L STICK RIGHT'), b(17, 'L STICK LEFT'), b(18, 'L STICK DOWN'), b(19, 'L STICK UP'),
        b(20, 'R STICK RIGHT'), b(21, 'R STICK LEFT'), b(22, 'R STICK DOWN'), b(23, 'R STICK UP'),
    ],
};

const ALIASES: Record<string, string> = {
    gbc: 'gb',
    nes: 'gb',
    segaCD: 'segaMD',
    sega32x: 'segaMD',
    mame2003_plus: 'mame',
};

/** Whether changing the type of controller changes what there is to bind. */
export const buttonsVaryByDevice = (core: string): boolean => core in DEVICE_SCHEMES;

/** The buttons to bind for a system, and for the type of controller where that changes them. */
export const getButtonsForCore = (core: string, device?: number | null): ButtonDef[] =>
    (device != null && DEVICE_SCHEMES[core]?.[device]) || (SCHEMES[ALIASES[core] ?? core] ?? SCHEMES.default);

/**
 * Retropad ids the given core actually uses. Bindings driving any other id are
 * dropped before reaching the core — otherwise the default mapping of e.g.
 * Tab/KeyR/gamepad-buttons-6-7 → L2/R2 (retropad 12/13) silently activates
 * core-specific functions hidden behind those slots, like mGBA's Turbo A/B.
 */
export const getRetroIdsForCore = (core: string): ReadonlySet<number> => {
    // The type of controller can change mid-game, so allow what any of them uses.
    const schemes = core in DEVICE_SCHEMES ? Object.values(DEVICE_SCHEMES[core]) : [getButtonsForCore(core)];
    return new Set(schemes.flat().map(b => b.id));
};
