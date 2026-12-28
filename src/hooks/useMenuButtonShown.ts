import { useEffect, useState, type RefObject } from 'react';
import { useIsTouch } from '@/hooks/useIsTouch';
import { useTimer } from '@/hooks/useTimer';

/** How long the button stays up. */
const VISIBLE_MS = 2000;
/** Longer on touch, where nothing keeps it up as moving the mouse does. */
const TOUCH_VISIBLE_MS = 4000;
/** Where the mouse is the game's pointer, it has to come this near the button to bring it up, in pixels. */
const REACH = 90;
/** Only a quick, near-stationary touch is a tap, rather than a swipe or a long press. */
const TAP_PX = 12;
const TAP_MS = 600;

/** How far a point is from an element's box. */
function distanceTo(el: Element, x: number, y: number): number {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
}

interface MenuButtonOptions {
    buttonRef: RefObject<HTMLButtonElement | null>;
    /** A game runs that the menu can be opened over. */
    enabled: boolean;
    /** What the game is drawn in, for taps on it. */
    gameRef: RefObject<HTMLElement | null>;
    canvasRef: RefObject<HTMLCanvasElement | null>;
    /** The mouse is the game's pointer. */
    pointerIsMouse: boolean;
}

/**
 * Whether to show the button that opens the menu: for a moment once the mouse
 * moves, or on touch, from one tap on the game to the next. Never while the
 * game has captured the mouse, whose movements would keep bringing it up.
 */
export function useMenuButtonShown({ buttonRef, enabled, gameRef, canvasRef, pointerIsMouse }: MenuButtonOptions): boolean {
    const isTouch = useIsTouch();
    const [shown, setShown] = useState(false);
    const [mouseCaptured, setMouseCaptured] = useState(false);
    const hideTimer = useTimer();
    const active = enabled && !mouseCaptured;
    if (!active && shown) setShown(false);

    useEffect(() => {
        const onChange = () => setMouseCaptured(document.pointerLockElement === canvasRef.current);
        document.addEventListener('pointerlockchange', onChange);
        return () => document.removeEventListener('pointerlockchange', onChange);
    }, [canvasRef]);

    useEffect(() => {
        if (!active || isTouch) return;
        const onMove = (e: MouseEvent) => {
            const button = buttonRef.current;
            if (pointerIsMouse && button && distanceTo(button, e.clientX, e.clientY) > REACH) return;
            setShown(true);
            // It stays up while the mouse rests on it.
            if (e.target instanceof Node && button?.contains(e.target)) hideTimer.clear();
            else hideTimer.set(() => setShown(false), VISIBLE_MS);
        };
        window.addEventListener('mousemove', onMove);
        return () => {
            window.removeEventListener('mousemove', onMove);
            hideTimer.clear();
        };
    }, [active, isTouch, pointerIsMouse, hideTimer, buttonRef]);

    // Captured, before the core's own listeners on its canvas: those call
    // preventDefault, so there's never a click. The button isn't inside the
    // element listened to, so tapping it doesn't count.
    useEffect(() => {
        const game = gameRef.current;
        if (!active || !isTouch || !game) return;
        let start: { x: number; y: number; at: number } | null = null;
        const onStart = (e: TouchEvent) => {
            const [touch] = e.touches;
            start = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, at: e.timeStamp } : null;
        };
        const onEnd = (e: TouchEvent) => {
            const [touch] = e.changedTouches;
            const isTap = start && touch
                && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) <= TAP_PX && e.timeStamp - start.at <= TAP_MS;
            start = null;
            if (isTap) setShown(v => !v);
        };
        const how = { capture: true, passive: true };
        game.addEventListener('touchstart', onStart, how);
        game.addEventListener('touchend', onEnd, how);
        return () => {
            game.removeEventListener('touchstart', onStart, how);
            game.removeEventListener('touchend', onEnd, how);
        };
    }, [active, isTouch, gameRef]);

    useEffect(() => {
        if (!isTouch || !shown) return;
        hideTimer.set(() => setShown(false), TOUCH_VISIBLE_MS);
        return hideTimer.clear;
    }, [isTouch, shown, hideTimer]);

    return shown;
}
