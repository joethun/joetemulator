import { useEffect } from 'react';
import { createListeners } from '@/lib/utils';

/**
 * What the person is driving the page with, written to <html> for CSS (globals.css):
 *  - data-no-pointer from when the controller is used until the mouse is: where
 *    it was left isn't where anyone is pointing, so nothing under it lights up.
 *  - data-no-ring from then until a key is pressed: the controller moves focus,
 *    but has its own highlight (data-pad-focused); only the keyboard shows a ring.
 * A key and the mouse each bring back only their own, so taking turns with a
 * controller never lights two things at once.
 */
type InputMode = 'pointer' | 'keyboard' | 'gamepad';

let mode: InputMode = 'pointer';
const listeners = createListeners();
export const subscribeInputMode = listeners.subscribe;

export const getInputMode = () => mode;

export function setInputMode(next: InputMode) {
    if (next === mode) return;
    mode = next;
    const root = document.documentElement;
    const pad = next === 'gamepad';
    if (next !== 'keyboard') root.toggleAttribute('data-no-pointer', pad);
    if (next !== 'pointer') root.toggleAttribute('data-no-ring', pad);
    listeners.emit();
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
