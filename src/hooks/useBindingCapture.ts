import { useEffect, useEffectEvent, useState } from 'react';
import { useSuspendPadNav } from '@/lib/gamepad/state';
import type { InputBindings, KeyHotkey, PadHotkey } from '@/lib/ra/controls/bindings';
import { capturePad } from '@/lib/ra/controls/capture-pad';
import { assignPad, bindKey, bindPad, unassignPad } from '@/lib/ra/controls/edit-bindings';

/** What the next press is for. `button` is a retropad id. */
export type CaptureTarget =
    | { kind: 'key' | 'pad'; player: number; button: number }
    | { kind: 'hotkey-key'; hotkey: KeyHotkey }
    | { kind: 'hotkey-pad'; hotkey: PadHotkey }
    /** Any press, on the controller this player is to use. */
    | { kind: 'assign'; player: number };

/** Waits for a press, once there's a target for it, and binds it to that. Esc cancels. */
export function useBindingCapture(bindings: InputBindings, onChange: (next: InputBindings) => void) {
    const [target, setTarget] = useState<CaptureTarget | null>(null);
    const fromKeyboard = target?.kind === 'key' || target?.kind === 'hotkey-key';
    const fromPad = target !== null && !fromKeyboard;
    // The press is the binding, so it mustn't also move around the panel.
    useSuspendPadNav(fromPad);

    const bind = (next: InputBindings | null) => {
        if (next) onChange(next);
        setTarget(null);
    };

    const onKey = useEffectEvent((e: KeyboardEvent) => {
        if (!target || (fromPad && e.code !== 'Escape')) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape') bind(target.kind === 'assign' ? unassignPad(bindings, target.player) : null);
        else if (target.kind === 'key') bind(bindKey(bindings, target.player, target.button, e.code));
        else if (target.kind === 'hotkey-key') bind({ ...bindings, [target.hotkey]: e.code });
    });
    useEffect(() => {
        if (!target) return;
        const listener = (e: KeyboardEvent) => onKey(e);
        window.addEventListener('keydown', listener, { capture: true });
        return () => window.removeEventListener('keydown', listener, { capture: true });
    }, [target]);

    const onPad = useEffectEvent(({ pad, sources }: Parameters<Parameters<typeof capturePad>[1]>[0]) => {
        const [first] = sources;
        if (target?.kind === 'pad') bind(bindPad(bindings, target.player, target.button, sources));
        else if (target?.kind === 'assign') bind(assignPad(bindings, target.player, pad));
        else if (target?.kind === 'hotkey-pad' && first.kind === 'button') bind({ ...bindings, [target.hotkey]: first.index });
    });
    useEffect(() => {
        if (!target || !fromPad) return;
        return capturePad(target.kind === 'pad', captured => onPad(captured));
    }, [target, fromPad]);

    return { target, listen: setTarget, cancel: () => setTarget(null) };
}
