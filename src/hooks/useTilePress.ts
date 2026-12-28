'use client';

import { useEffect, useRef, useState } from 'react';
import { TOUCH_QUERY } from '@/hooks/useIsTouch';
import { useTimer } from '@/hooks/useTimer';

/** Hold this long on touch to open the game's page. */
const LONG_PRESS_MS = 450;

/**
 * Presses on a library tile, as in the original library: a click plays (on
 * touch the first tap selects and the second plays, so a stray tap while
 * scrolling launches nothing). Right-click, a long press or the menu key
 * runs `onSecondary` (opening the game's page).
 */
export function useTilePress(onActivate: () => void, onSecondary: () => void) {
    const ref = useRef<HTMLDivElement>(null);
    const longPress = useTimer();
    // Set once a long press has fired, so the click (and, on Android, the
    // contextmenu event) that follows the same touch is ignored.
    const longPressed = useRef(false);
    const [selected, setSelected] = useState(false);

    // A selected tile lets go when you touch anywhere else.
    useEffect(() => {
        if (!selected) return;
        const dismiss = (e: Event) => {
            if (!ref.current?.contains(e.target as Node)) setSelected(false);
        };
        document.addEventListener('touchstart', dismiss);
        document.addEventListener('mousedown', dismiss);
        return () => {
            document.removeEventListener('touchstart', dismiss);
            document.removeEventListener('mousedown', dismiss);
        };
    }, [selected]);

    const secondary = () => {
        setSelected(false);
        onSecondary();
    };

    return {
        selected,
        props: {
            ref,
            role: 'button',
            tabIndex: 0,
            'aria-keyshortcuts': 'Shift+F10',
            'data-selected': selected || undefined,
            // On a controller X does what a right-click does.
            'data-pad-x': 'details',
            onClick: () => {
                if (longPressed.current) { longPressed.current = false; return; }
                if (window.matchMedia(TOUCH_QUERY).matches && !selected) { setSelected(true); return; }
                onActivate();
            },
            onContextMenu: (e: React.MouseEvent) => {
                e.preventDefault();
                if (!longPressed.current) secondary();
            },
            onTouchStart: () => {
                longPressed.current = false;
                longPress.set(() => { longPressed.current = true; secondary(); }, LONG_PRESS_MS);
            },
            onTouchMove: () => longPress.clear(),
            onTouchCancel: () => longPress.clear(),
            onTouchEnd: (e: React.TouchEvent) => {
                longPress.clear();
                if (longPressed.current && e.cancelable) e.preventDefault();
            },
            onKeyDown: (e: React.KeyboardEvent) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onActivate();
                } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                    e.preventDefault();
                    secondary();
                }
            },
        },
    };
}
