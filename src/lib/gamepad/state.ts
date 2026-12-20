import { useEffect, useSyncExternalStore } from 'react';

/**
 * What the person is driving the page with. 'gamepad' is written to
 * <html data-input="gamepad"> so CSS can draw the controller's focus ring
 * and set the mouse cursor aside.
 */
export type InputMode = 'pointer' | 'keyboard' | 'gamepad';

let mode: InputMode = 'pointer';
const modeListeners = new Set<() => void>();

export const getInputMode = () => mode;

export function setInputMode(next: InputMode) {
    if (next === mode) return;
    mode = next;
    if (next === 'gamepad') document.documentElement.dataset.input = 'gamepad';
    else delete document.documentElement.dataset.input;
    modeListeners.forEach(l => l());
}

export function subscribeInputMode(cb: () => void) {
    modeListeners.add(cb);
    return () => { modeListeners.delete(cb); };
}

export function useInputMode(): InputMode {
    return useSyncExternalStore(subscribeInputMode, getInputMode, () => 'pointer');
}

/** How many things are holding the controller for themselves right now. */
let holds = 0;

/** True while a game is being played or a binding is listening for a pad button. */
export const padNavSuspended = () => holds > 0;

/**
 * While `active`, the controller stops moving around the page: the pad is
 * playing a game, or a binding is waiting for a button to be pressed.
 */
export function useSuspendPadNav(active: boolean) {
    useEffect(() => {
        if (!active) return;
        holds++;
        return () => { holds--; };
    }, [active]);
}
