import type { GameController } from '@/lib/ra/game';
import { isTextField } from '@/lib/gamepad/focus';
import { readPads, type PadView } from '@/lib/gamepad/layout';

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
const NUM_BUTTONS = 16;
const NUM_ANALOG = 8;
export const ANALOG_BASE = 16;
/** Value of a stick held all the way in one direction. */
export const ANALOG_MAX = 0x7fff;
/** Below this stick magnitude we report 0 — kills small idle drift so the diff doesn't churn. */
const ANALOG_DEADZONE = 0.12;
/** Threshold for treating an axis source as "pressed" when driving a digital retropad id. */
const AXIS_DIGITAL_THRESHOLD = 0.5;
/**
 * Holding Select and Start together this long also opens the in-game menu.
 * Browsers often don't report a pad's Home button (Xbox pads on Windows, for
 * one), and without this a controller couldn't leave the game. A hold rather
 * than a tap, so soft-reset combos that include both still reach the game.
 */
const MENU_COMBO = [8, 9];
const MENU_COMBO_HOLD_MS = 500;

/**
 * Value a fully-held digital source (a key) sends for a retropad id. Analog ids
 * carry a magnitude, not a flag — sending 1 there reads as a ~0.003% stick
 * deflection and is swallowed by the core's deadzone, so a key bound to e.g.
 * N64 STICK UP would do nothing.
 */
const pressValue = (retroId: number): number => retroId >= ANALOG_BASE ? ANALOG_MAX : 1;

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
const DEFAULT_GAMEPAD_BINDING: GamepadBinding = {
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

export interface InputBindings {
    keyMap: KeyMap;
    gamepadBindings?: Record<number, GamepadBinding>;
    gamepadAssignment?: Record<number, number>;
    fastForwardKey?: string;
    saveStateKey?: string;
    loadStateKey?: string;
    fastForwardGamepad?: number;
    saveStateGamepad?: number;
    loadStateGamepad?: number;
    /** Opens and closes the in-game menu. */
    menuKey?: string;
    menuGamepad?: number;
}

export const DEFAULT_BINDINGS: Required<InputBindings> = {
    keyMap: DEFAULT_KEYMAP,
    gamepadBindings: DEFAULT_GAMEPAD_BY_PLAYER,
    gamepadAssignment: {},
    fastForwardKey: '',
    saveStateKey: 'F1',
    loadStateKey: 'F2',
    fastForwardGamepad: -1,
    saveStateGamepad: -1,
    loadStateGamepad: -1,
    menuKey: 'Escape',
    // The standard mapping's centre (Home / Guide) button.
    menuGamepad: 16,
};

/**
 * Drop key and gamepad bindings whose retropad id isn't in {@link allowedIds}.
 * Hotkeys are passed through — they're keycodes / hw button indices, not retropad ids.
 */
export function filterBindingsToButtons(
    bindings: InputBindings,
    allowedIds: ReadonlySet<number>,
): InputBindings {
    const keyMap: KeyMap = {};
    for (const code in bindings.keyMap) {
        const bind = bindings.keyMap[code];
        if (allowedIds.has(bind.button)) keyMap[code] = bind;
    }
    let gamepadBindings: Record<number, GamepadBinding> | undefined;
    const src = bindings.gamepadBindings;
    if (src) {
        gamepadBindings = {};
        for (const pStr in src) {
            const binding = src[+pStr];
            const inner: GamepadBinding = {};
            for (const retroStr in binding) {
                const retro = +retroStr;
                if (allowedIds.has(retro)) inner[retro] = binding[retro];
            }
            gamepadBindings[+pStr] = inner;
        }
    }
    return { ...bindings, keyMap, gamepadBindings };
}

export interface InputHandlers {
    onSaveState?: () => void;
    onLoadState?: () => void;
    onMenu?: () => void;
}

export const isPressed = (pad: PadView, idx: number): boolean => {
    const b = pad.buttons[idx];
    return !!b && (b.pressed || b.value > 0.5);
};

const anyPressed = (pads: (PadView | null)[], idx: number): boolean => {
    if (idx < 0) return false;
    for (const pad of pads) if (pad && isPressed(pad, idx)) return true;
    return false;
};

/** Signed deflection of a source in [0, 1] (axis past deadzone, or button as 0/1). */
const sourceDeflection = (pad: PadView, s: GamepadSource): number => {
    if (s.kind === 'button') return isPressed(pad, s.index) ? 1 : 0;
    const raw = (pad.axes[s.axis] ?? 0) * s.sign;
    if (!Number.isFinite(raw) || raw < ANALOG_DEADZONE) return 0;
    return raw >= 1 ? 1 : raw;
};

const keyboardPlayers = (b: InputBindings): ReadonlySet<number> =>
    new Set(Object.values(b.keyMap).map(bind => bind.player));

export class InputController {
    private readonly pressed = new Set<string>();
    /** Flat per-frame state for gamepad-driven buttons: index = player*16 + button. */
    private readonly gpDesired = new Uint8Array(NUM_PLAYERS * NUM_BUTTONS);
    private readonly gpCurrent = new Uint8Array(NUM_PLAYERS * NUM_BUTTONS);
    /** Last-emitted analog magnitude per (player, analog-button-offset) for diffing. */
    private readonly gpAnalogCurrent = new Int16Array(NUM_PLAYERS * NUM_ANALOG);
    private readonly gpAnalogDesired = new Int16Array(NUM_PLAYERS * NUM_ANALOG);
    /** Players with something to play with: a pad, or keys bound to them. */
    private readonly connected = Array.from({ length: NUM_PLAYERS }, (_, player) => player === 0);
    private rafId: number | null = null;
    private keyboardPlayers: ReadonlySet<number>;
    private attached = false;
    private ffActive = false;
    /** While the game is paused, keys and pads stop reaching it (so menus can use them). */
    private suspended = false;
    private hkPrev = { fast: false, save: false, load: false, menu: false };
    /**
     * Per pad index, the inputs that were held when the game got the pad
     * (back from the menu, or at boot): ignored until let go, so the A that
     * pressed "resume" or the B that closed the menu doesn't also reach the game.
     */
    private latched = new Map<number, Map<string, GamepadSource>>();
    private comboSince: number | null = null;
    private comboFired = false;

    constructor(
        private readonly gc: GameController,
        private bindings: InputBindings,
        private handlers: InputHandlers = {},
    ) {
        this.keyboardPlayers = keyboardPlayers(bindings);
    }

    setBindings(bindings: InputBindings): void {
        this.bindings = bindings;
        this.keyboardPlayers = keyboardPlayers(bindings);
    }

    /** Stop (or restart) passing input to the game. Hotkeys keep working. */
    setSuspended(on: boolean): void {
        if (this.suspended === on) return;
        if (on) {
            // Let go of anything held so the game doesn't resume with a stuck button.
            const menuHeld = this.hkPrev.menu;
            this.releaseAll();
            this.hkPrev.menu = menuHeld;
        } else {
            this.latchHeld();
        }
        this.suspended = on;
    }

    attach(): void {
        if (this.attached) return;
        this.attached = true;
        // The press that launched the game may still be held.
        this.latchHeld();
        document.addEventListener('keydown', this.onKeyDown);
        document.addEventListener('keyup',   this.onKeyUp);
        window.addEventListener('blur', this.releaseAll);
        this.rafId = requestAnimationFrame(this.gamepadTick);
    }

    private latchHeld(): void {
        this.latched.clear();
        for (const pad of readPads()) {
            if (!pad) continue;
            const held = new Map<string, GamepadSource>();
            for (let i = 0; i < pad.buttons.length; i++) {
                if (isPressed(pad, i)) held.set(`b${i}`, { kind: 'button', index: i });
            }
            for (let i = 0; i < pad.axes.length; i++) {
                const v = pad.axes[i];
                if (Math.abs(v) >= AXIS_DIGITAL_THRESHOLD) {
                    const src: GamepadSource = { kind: 'axis', axis: i, sign: v > 0 ? 1 : -1 };
                    held.set(sourceKey(src), src);
                }
            }
            if (held.size) this.latched.set(pad.index, held);
        }
    }

    /** Forget latched inputs that have been let go. */
    private unlatchReleased(pads: (PadView | null)[]): void {
        for (const [index, held] of this.latched) {
            const pad = pads[index];
            if (!pad) { this.latched.delete(index); continue; }
            for (const [key, src] of held) {
                const active = src.kind === 'button'
                    ? isPressed(pad, src.index)
                    : (pad.axes[src.axis] ?? 0) * src.sign >= AXIS_DIGITAL_THRESHOLD / 2;
                if (!active) held.delete(key);
            }
            if (!held.size) this.latched.delete(index);
        }
    }

    /** Pressed, and not still held over from before the game had the pad. */
    private livePressed(pad: PadView, idx: number): boolean {
        return isPressed(pad, idx) && !this.latched.get(pad.index)?.has(`b${idx}`);
    }

    detach(): void {
        if (!this.attached) return;
        this.attached = false;
        document.removeEventListener('keydown', this.onKeyDown);
        document.removeEventListener('keyup',   this.onKeyUp);
        window.removeEventListener('blur', this.releaseAll);
        if (this.rafId != null) cancelAnimationFrame(this.rafId);
        this.rafId = null;
        this.releaseAll();
    }

    private setFastForward(active: boolean): void {
        if (this.ffActive === active) return;
        this.ffActive = active;
        this.gc.toggleFastForward(active);
    }

    private onKeyDown = (e: KeyboardEvent): void => {
        if (e.repeat) return;
        const code = e.code;
        const b = this.bindings;

        // What's typed into a field on the page is only that, whatever the key would do.
        if (e.key.length === 1 && isTextField(document.activeElement)) return;
        // A key the page already handled (Esc closing a panel or the menu itself) isn't also a toggle.
        if (code === b.menuKey)        { if (!e.defaultPrevented) { e.preventDefault(); this.handlers.onMenu?.(); } return; }
        if (code === b.saveStateKey)   { e.preventDefault(); this.handlers.onSaveState?.(); return; }
        if (code === b.loadStateKey)   { e.preventDefault(); this.handlers.onLoadState?.(); return; }
        // Paused: leave every other key to the page (Enter on a button, arrows in a list).
        if (this.suspended) return;
        if (code === b.fastForwardKey) { e.preventDefault(); this.setFastForward(true);  return; }

        const bind = b.keyMap[code];
        if (!bind || this.pressed.has(code)) return;
        e.preventDefault();
        this.pressed.add(code);
        this.gc.simulateInput(bind.player, bind.button, pressValue(bind.button));
    };

    private onKeyUp = (e: KeyboardEvent): void => {
        const code = e.code;
        if (code === this.bindings.fastForwardKey) { this.setFastForward(false); return; }
        const bind = this.bindings.keyMap[code];
        if (!bind || !this.pressed.has(code)) return;
        this.pressed.delete(code);
        this.gc.simulateInput(bind.player, bind.button, 0);
    };

    /** Emit simulateInput for every index where `desired` differs from `current`, then sync current. */
    private flush<T extends Uint8Array | Int16Array>(
        desired: T,
        current: T,
        stride: number,
        offset: number,
    ): void {
        for (let i = 0; i < desired.length; i++) {
            const d = desired[i];
            if (d !== current[i]) {
                current[i] = d;
                this.gc.simulateInput((i / stride) | 0, offset + (i % stride), d);
            }
        }
    }

    private releaseAll = (): void => {
        for (const code of this.pressed) {
            const bind = this.bindings.keyMap[code];
            if (bind) this.gc.simulateInput(bind.player, bind.button, 0);
        }
        this.pressed.clear();

        this.gpDesired.fill(0);
        this.gpAnalogDesired.fill(0);
        this.flush(this.gpDesired, this.gpCurrent, NUM_BUTTONS, 0);
        this.flush(this.gpAnalogDesired, this.gpAnalogCurrent, NUM_ANALOG, ANALOG_BASE);

        this.setFastForward(false);
        this.hkPrev = { fast: false, save: false, load: false, menu: false };
    };

    private gamepadTick = (): void => {
        // In the standard layout, which the bindings are written in.
        const pads = readPads();
        const b = this.bindings;
        const assignment = b.gamepadAssignment;
        const gpBindings = b.gamepadBindings;
        const desired = this.gpDesired;
        const current = this.gpCurrent;
        const analogCurrent = this.gpAnalogCurrent;
        const analogDesired = this.gpAnalogDesired;
        desired.fill(0);
        analogDesired.fill(0);
        if (this.latched.size) this.unlatchReleased(pads);

        for (let player = 1; player < NUM_PLAYERS; player++) {
            const on = !!pads[assignment?.[player] ?? player] || this.keyboardPlayers.has(player);
            if (on === this.connected[player]) continue;
            this.connected[player] = on;
            this.gc.setPlayerConnected?.(player, on);
        }

        // Suspended: everything stays released (only the hotkeys below are read).
        for (let player = 0; !this.suspended && player < NUM_PLAYERS; player++) {
            const pad = pads[assignment?.[player] ?? player];
            if (!pad) continue;
            const binding = gpBindings?.[player] ?? DEFAULT_GAMEPAD_BINDING;
            const base = player * NUM_BUTTONS;
            const aBase = player * NUM_ANALOG;
            const held = this.latched.get(pad.index);
            const deflection = held
                ? (s: GamepadSource) => (held.has(sourceKey(s)) ? 0 : sourceDeflection(pad, s))
                : (s: GamepadSource) => sourceDeflection(pad, s);

            for (const retroStr in binding) {
                const retro = +retroStr;
                const sources = binding[retro];
                if (!sources || sources.length === 0) continue;

                if (retro < ANALOG_BASE) {
                    for (let i = 0; i < sources.length; i++) {
                        if (deflection(sources[i]) >= AXIS_DIGITAL_THRESHOLD) {
                            desired[base + retro] = 1;
                            break;
                        }
                    }
                } else {
                    let max = 0;
                    for (let i = 0; i < sources.length; i++) {
                        const d = deflection(sources[i]);
                        if (d > max) max = d;
                    }
                    if (max > 0) analogDesired[aBase + (retro - ANALOG_BASE)] = Math.round(max * ANALOG_MAX);
                }
            }
        }

        this.flush(desired, current, NUM_BUTTONS, 0);
        this.flush(analogDesired, analogCurrent, NUM_ANALOG, ANALOG_BASE);

        // System hotkey buttons — fire on any pad.
        const fast   = !this.suspended && anyPressed(pads, b.fastForwardGamepad ?? -1);
        const save   = anyPressed(pads, b.saveStateGamepad   ?? -1);
        const load   = anyPressed(pads, b.loadStateGamepad   ?? -1);
        const menu   = anyPressed(pads, b.menuGamepad        ?? -1);
        const hk = this.hkPrev;
        if (fast   !== hk.fast)          this.setFastForward(fast);
        if (save   && !hk.save)          this.handlers.onSaveState?.();
        if (load   && !hk.load)          this.handlers.onLoadState?.();
        if (menu   && !hk.menu)          this.handlers.onMenu?.();
        hk.fast = fast; hk.save = save; hk.load = load; hk.menu = menu;

        // Select + Start, held, toggles the menu too.
        const combo = pads.some(pad => !!pad && MENU_COMBO.every(i => this.livePressed(pad, i)));
        if (!combo) {
            this.comboSince = null;
            this.comboFired = false;
        } else if (this.comboSince === null) {
            this.comboSince = performance.now();
        } else if (!this.comboFired && performance.now() - this.comboSince >= MENU_COMBO_HOLD_MS) {
            this.comboFired = true;
            this.handlers.onMenu?.();
        }

        this.rafId = requestAnimationFrame(this.gamepadTick);
    };
}
