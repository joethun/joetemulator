// What plays the game: which keys and pad inputs drive each retropad id, and the hotkeys.

const RetroPad = {
    B: 0, Y: 1, SELECT: 2, START: 3,
    UP: 4, DOWN: 5, LEFT: 6, RIGHT: 7,
    A: 8, X: 9, L: 10, R: 11, L2: 12, R2: 13, L3: 14, R3: 15,
} as const;

/** Offsets into the per-player analog block; absolute retropad ids = ANALOG_BASE + offset. */
const RetroAnalog = {
    L_RIGHT: 0, L_LEFT: 1, L_DOWN: 2, L_UP: 3,
    R_RIGHT: 4, R_LEFT: 5, R_DOWN: 6, R_UP: 7,
} as const;

export const NUM_PLAYERS = 4;
export const NUM_BUTTONS = 16;
export const NUM_ANALOG = 8;
export const ANALOG_BASE = 16;
/** Value of a stick held all the way in one direction. */
export const ANALOG_MAX = 0x7fff;

export type KeyMap = Record<string, { player: number; button: number }>;

/**
 * A physical input on a gamepad that can drive a retropad id:
 *  - 'button': a face/shoulder/dpad button on the pad
 *  - 'axis':   one direction (sign) of a stick/trigger axis
 *
 * Any retropad id (digital 0..15 or analog 16..23) can be driven by any
 * combination of these. For a digital id, *any* active source pressed = pressed.
 * For an analog id, the max magnitude across sources wins (a held button
 * counts as full deflection).
 */
export type GamepadSource =
    | { kind: 'button'; index: number }
    | { kind: 'axis'; axis: number; sign: 1 | -1 };

/** retropad id → physical sources that drive it. */
export type GamepadBinding = Record<number, GamepadSource[]>;

export const sourceKey = (s: GamepadSource): string =>
    s.kind === 'button' ? `b${s.index}` : `a${s.axis}${s.sign > 0 ? '+' : '-'}`;

const DEFAULT_KEYMAP: KeyMap = {
    ArrowUp:    { player: 0, button: RetroPad.UP },
    ArrowDown:  { player: 0, button: RetroPad.DOWN },
    ArrowLeft:  { player: 0, button: RetroPad.LEFT },
    ArrowRight: { player: 0, button: RetroPad.RIGHT },
    KeyX:       { player: 0, button: RetroPad.B },
    KeyZ:       { player: 0, button: RetroPad.A },
    KeyS:       { player: 0, button: RetroPad.Y },
    KeyA:       { player: 0, button: RetroPad.X },
    KeyQ:       { player: 0, button: RetroPad.L },
    KeyE:       { player: 0, button: RetroPad.R },
    Tab:        { player: 0, button: RetroPad.L2 },
    KeyR:       { player: 0, button: RetroPad.R2 },
    // melonDS DS puts the DS microphone on L3 (it was L2 up to core 1.2.0, which
    // is why Tab used to trigger it by accident). Cores that don't use L3 drop
    // this binding in filterBindingsToButtons, so it's inert for them.
    KeyM:       { player: 0, button: RetroPad.L3 },
    Enter:      { player: 0, button: RetroPad.START },
    KeyV:       { player: 0, button: RetroPad.SELECT },
    // The sticks, away from the hand on the buttons.
    KeyI:       { player: 0, button: ANALOG_BASE + RetroAnalog.L_UP },
    KeyK:       { player: 0, button: ANALOG_BASE + RetroAnalog.L_DOWN },
    KeyJ:       { player: 0, button: ANALOG_BASE + RetroAnalog.L_LEFT },
    KeyL:       { player: 0, button: ANALOG_BASE + RetroAnalog.L_RIGHT },
    KeyT:       { player: 0, button: ANALOG_BASE + RetroAnalog.R_UP },
    KeyG:       { player: 0, button: ANALOG_BASE + RetroAnalog.R_DOWN },
    KeyF:       { player: 0, button: ANALOG_BASE + RetroAnalog.R_LEFT },
    KeyH:       { player: 0, button: ANALOG_BASE + RetroAnalog.R_RIGHT },
};

const btn = (index: number): GamepadSource => ({ kind: 'button', index });
const axis = (axis: number, sign: 1 | -1): GamepadSource => ({ kind: 'axis', axis, sign });

/** Standard mapping: face/shoulder/dpad to buttons, sticks to axes 0/1 and 2/3. */
export const DEFAULT_GAMEPAD_BINDING: GamepadBinding = {
    [RetroPad.B]:      [btn(0)],
    [RetroPad.A]:      [btn(1)],
    [RetroPad.Y]:      [btn(2)],
    [RetroPad.X]:      [btn(3)],
    [RetroPad.L]:      [btn(4)],
    [RetroPad.R]:      [btn(5)],
    [RetroPad.L2]:     [btn(6)],
    [RetroPad.R2]:     [btn(7)],
    [RetroPad.SELECT]: [btn(8)],
    [RetroPad.START]:  [btn(9)],
    [RetroPad.L3]:     [btn(10)],
    [RetroPad.R3]:     [btn(11)],
    [RetroPad.UP]:     [btn(12)],
    [RetroPad.DOWN]:   [btn(13)],
    [RetroPad.LEFT]:   [btn(14)],
    [RetroPad.RIGHT]:  [btn(15)],
    [ANALOG_BASE + RetroAnalog.L_RIGHT]: [axis(0,  1)],
    [ANALOG_BASE + RetroAnalog.L_LEFT]:  [axis(0, -1)],
    [ANALOG_BASE + RetroAnalog.L_DOWN]:  [axis(1,  1)],
    [ANALOG_BASE + RetroAnalog.L_UP]:    [axis(1, -1)],
    [ANALOG_BASE + RetroAnalog.R_RIGHT]: [axis(2,  1)],
    [ANALOG_BASE + RetroAnalog.R_LEFT]:  [axis(2, -1)],
    [ANALOG_BASE + RetroAnalog.R_DOWN]:  [axis(3,  1)],
    [ANALOG_BASE + RetroAnalog.R_UP]:    [axis(3, -1)],
};

const DEFAULT_GAMEPAD_BY_PLAYER: Record<number, GamepadBinding> = Object.fromEntries(
    Array.from({ length: NUM_PLAYERS }, (_, p) => [p, DEFAULT_GAMEPAD_BINDING]),
);

/** The keyboard's hotkeys: codes of keys, or '' for none. */
export type KeyHotkey = 'menuKey' | 'fastForwardKey' | 'saveStateKey' | 'loadStateKey';
/** Those of the controllers: buttons in the standard mapping, or -1 for none. */
export type PadHotkey = 'menuGamepad' | 'fastForwardGamepad' | 'saveStateGamepad' | 'loadStateGamepad';

export interface InputBindings extends Record<KeyHotkey, string>, Record<PadHotkey, number> {
    keyMap: KeyMap;
    /** By player. */
    gamepadBindings: Record<number, GamepadBinding>;
    /** Player -> index of the pad they chose. The others use the one with their own number. */
    gamepadAssignment: Record<number, number>;
}

export const DEFAULT_BINDINGS: InputBindings = {
    keyMap: DEFAULT_KEYMAP,
    gamepadBindings: DEFAULT_GAMEPAD_BY_PLAYER,
    gamepadAssignment: {},
    fastForwardKey: '',
    saveStateKey: 'F1',
    loadStateKey: 'F2',
    fastForwardGamepad: -1,
    saveStateGamepad: -1,
    loadStateGamepad: -1,
    // Opens and closes the in-game menu.
    menuKey: 'Escape',
    // The standard mapping's centre (Home / Guide) button.
    menuGamepad: 16,
};

/** The entries of a record keyed by retropad id that a system uses. */
const pickButtons = <T>(binding: Record<number, T>, allowedIds: ReadonlySet<number>): Record<number, T> =>
    Object.fromEntries(Object.entries(binding).filter(([button]) => allowedIds.has(Number(button))));

/**
 * Drop key and gamepad bindings whose retropad id isn't in {@link allowedIds}.
 * Hotkeys are passed through — they're keycodes / hw button indices, not retropad ids.
 */
export const filterBindingsToButtons = (bindings: InputBindings, allowedIds: ReadonlySet<number>): InputBindings => ({
    ...bindings,
    keyMap: Object.fromEntries(Object.entries(bindings.keyMap).filter(([, bind]) => allowedIds.has(bind.button))),
    gamepadBindings: Object.fromEntries(
        Object.entries(bindings.gamepadBindings).map(([player, binding]) => [player, pickButtons(binding, allowedIds)])),
});
