import { useEffect, useEffectEvent } from 'react';

/** Listen for an event on the window while `active`. `handler` can be a new function each render. */
export function useWindowEvent<K extends keyof WindowEventMap>(type: K, handler: (e: WindowEventMap[K]) => void, active = true): void {
    const onEvent = useEffectEvent(handler);
    useEffect(() => {
        if (!active) return;
        const listener = (e: WindowEventMap[K]) => onEvent(e);
        window.addEventListener(type, listener);
        return () => window.removeEventListener(type, listener);
    }, [type, active]);
}
