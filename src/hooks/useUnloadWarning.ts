import { useEffect, useEffectEvent } from 'react';

/**
 * Shows the browser's "are you sure you want to leave?" prompt on tab
 * close/refresh/navigation while `active` is true.
 *
 * @param shouldWarn Optional last-moment check — return false to let an
 * intentional reload through without the prompt.
 */
export function useUnloadWarning(active: boolean, shouldWarn?: () => boolean): void {
    const warn = useEffectEvent((e: BeforeUnloadEvent) => {
        // Calling preventDefault() triggers the prompt in all current
        // browsers; the legacy event.returnValue is deprecated.
        if (shouldWarn?.() ?? true) e.preventDefault();
    });
    useEffect(() => {
        if (!active) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => warn(e);
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [active]);
}
