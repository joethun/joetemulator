/**
 * Every pad seen through the browser's "standard" mapping (an Xbox-style
 * layout: A B X Y = 0-3, LB RB LT RT = 4-7, Select Start = 8 9, stick clicks
 * 10 11, d-pad 12-15, Home 16; left stick on axes 0 1, right on 2 3), which
 * menu navigation, the emulator's default bindings and the binding screen's
 * button names all assume.
 *
 * Most pads arrive with that mapping. One the browser can't identify comes
 * through raw instead; on Linux that's the kernel's order: A B C X Y Z LB RB
 * LT RT Select Start Home LS RS, the d-pad as a hat on axes 6 and 7, the
 * triggers as axes 4 and 5 resting at -1. An Xbox controller over Bluetooth
 * often shows up like that (as "Vendor: 0000 Product: 0000"). Those are
 * translated here, so their d-pad, X/Y, bumpers and Start do what they say.
 * Anything else raw is passed through as it is.
 */

/** A pad as the rest of the app reads it: a Gamepad, or one translated to the standard layout. */
export interface PadView {
    readonly index: number;
    readonly id: string;
    readonly mapping: GamepadMappingType;
    readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
    readonly axes: readonly number[];
}

/** For each standard button, the raw button it is on the Linux layout (-1: it's an axis there). */
const LINUX_BUTTONS = [0, 1, 3, 4, 6, 7, 8, 9, 10, 11, 13, 14, -1, -1, -1, -1, 12];
const LINUX_HAT = [6, 7];
/** [LT, RT] */
const LINUX_TRIGGERS = [5, 4];

const RELEASED = { pressed: false, value: 0 };
const HELD = { pressed: true, value: 1 };

const onLinux = () => /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);

/** Whether a raw pad is laid out the Linux way, so it can be translated. */
function isLinuxLayout(pad: Gamepad): boolean {
    return pad.mapping !== 'standard' && pad.buttons.length >= 15 && pad.axes.length >= 8 && onLinux();
}

/** A trigger axis (-1 at rest, 1 pulled in) as a button. */
function triggerButton(pad: Gamepad, axis: number, digital: number) {
    const raw = pad.axes[axis];
    const value = Math.max(raw === undefined ? 0 : (raw + 1) / 2, pad.buttons[digital]?.value ?? 0);
    return { pressed: value > 0.5 || !!pad.buttons[digital]?.pressed, value };
}

function standardView(pad: Gamepad): PadView {
    if (!isLinuxLayout(pad)) return pad;
    const buttons = LINUX_BUTTONS.map(raw => (raw >= 0 ? pad.buttons[raw] ?? RELEASED : RELEASED));
    const hx = pad.axes[LINUX_HAT[0]] ?? 0;
    const hy = pad.axes[LINUX_HAT[1]] ?? 0;
    buttons[12] = hy < -0.5 ? HELD : RELEASED;
    buttons[13] = hy > 0.5 ? HELD : RELEASED;
    buttons[14] = hx < -0.5 ? HELD : RELEASED;
    buttons[15] = hx > 0.5 ? HELD : RELEASED;
    buttons[6] = triggerButton(pad, LINUX_TRIGGERS[0], LINUX_BUTTONS[6]);
    buttons[7] = triggerButton(pad, LINUX_TRIGGERS[1], LINUX_BUTTONS[7]);
    return {
        index: pad.index,
        id: pad.id,
        mapping: 'standard',
        buttons,
        axes: [pad.axes[0] ?? 0, pad.axes[1] ?? 0, pad.axes[2] ?? 0, pad.axes[3] ?? 0],
    };
}

/** navigator.getGamepads(), each pad in the standard layout where it can be. Same slots, so indices match. */
export function readPads(): (PadView | null)[] {
    return [...(navigator.getGamepads?.() ?? [])].map(pad => (pad ? standardView(pad) : null));
}

export const isPressed = (pad: PadView, idx: number): boolean => {
    const b = pad.buttons[idx];
    return !!b && (b.pressed || b.value > 0.5);
};
