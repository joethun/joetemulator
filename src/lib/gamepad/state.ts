import { useEffect } from 'react';
import { createListeners } from '@/lib/utils';

/**
 * What the person is driving the page with, written to <html> for CSS (globals.css):
 *  - data-no-pointer from when the controller is used until the mouse is: where
 *    it was left isn't where anyone is pointing, so nothing under it lights up.
 *  - data-ring while the keyboard moves focus, which is when it's drawn (see setRing).
 *    A controller moves it too, but has its own highlight (data-pad-focused).
 * A key doesn't bring the pointer back, so taking turns with a controller never
 * lights two things at once.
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
    if (pad) setRing(false);
    listeners.emit();
}

/**
 * Show or hide the ring around what has focus. It's there from a key that gets
 * around the page (Tab, or an arrow in a menu) until a click or the controller.
 * Browsers would draw it after any key at all: Esc in a game opens the menu,
 * which puts focus on a tile, and that isn't someone finding their way by keyboard.
 */
export function setRing(on: boolean) {
    document.documentElement.toggleAttribute('data-ring', on);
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
