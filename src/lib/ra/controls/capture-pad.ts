import { isPressed, readPads, type PadView } from '@/lib/gamepad/layout';
import { sourceKey, type GamepadSource } from '@/lib/ra/controls/bindings';

/** How far a stick has to go, from where it was, to count. */
const AXIS_TRIGGER = 0.6;

interface Captured { pad: number; sources: GamepadSource[] }

/**
 * Waits for something to be pressed on any controller, in the standard layout,
 * which is what games read pads in. That's the first button pressed, or with
 * `chord`, all that's pressed on that pad, sticks too, until it's let go of.
 * What was held to begin with doesn't count. Returns a function that stops it.
 */
export function capturePad(chord: boolean, onCaptured: (captured: Captured) => void): () => void {
    /** Each pad's buttons as last seen, and its sticks when it was first. */
    const seen = new Map<number, { buttons: boolean[]; axes: readonly number[] }>();
    let held: { pad: number; sources: Map<string, GamepadSource> } | null = null;
    let started = false;
    let raf = 0;

    const add = (pad: PadView, source: GamepadSource) => {
        held ??= { pad: pad.index, sources: new Map() };
        if (held.pad === pad.index) held.sources.set(sourceKey(source), source);
    };
    const isHeld = (pad: PadView, s: GamepadSource) =>
        (s.kind === 'button' ? isPressed(pad, s.index) : (pad.axes[s.axis] ?? 0) * s.sign >= AXIS_TRIGGER);

    const look = (pad: PadView) => {
        let before = seen.get(pad.index);
        if (!before) {
            // Browsers only show a pad once something on it is pressed, so for one that comes up later, that counts.
            before = { buttons: pad.buttons.map((_, i) => !started && isPressed(pad, i)), axes: [...pad.axes] };
            seen.set(pad.index, before);
        }
        for (let i = 0; i < pad.buttons.length; i++) {
            const pressed = isPressed(pad, i);
            if (pressed && !before.buttons[i]) add(pad, { kind: 'button', index: i });
            before.buttons[i] = pressed;
        }
        if (!chord) return;
        for (let i = 0; i < pad.axes.length; i++) {
            const moved = pad.axes[i] - before.axes[i];
            if (Math.abs(moved) >= AXIS_TRIGGER) add(pad, { kind: 'axis', axis: i, sign: moved > 0 ? 1 : -1 });
        }
    };

    const tick = () => {
        const pads = readPads();
        for (const pad of pads) if (pad) look(pad);
        started = true;
        if (held) {
            const sources = [...held.sources.values()];
            const pad = pads[held.pad];
            if (!chord) { onCaptured({ pad: held.pad, sources: sources.slice(0, 1) }); return; }
            if (!pad || !sources.some(s => isHeld(pad, s))) { onCaptured({ pad: held.pad, sources }); return; }
        }
        raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
}
