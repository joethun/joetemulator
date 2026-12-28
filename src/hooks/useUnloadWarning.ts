import { useWindowEvent } from '@/hooks/useWindowEvent';

/**
 * Shows the browser's "are you sure you want to leave?" prompt on tab
 * close/refresh/navigation while `active` is true.
 *
 * @param shouldWarn Optional last-moment check — return false to let an
 * intentional reload through without the prompt.
 */
export function useUnloadWarning(active: boolean, shouldWarn?: () => boolean): void {
    // Calling preventDefault() triggers the prompt in all current browsers; the legacy event.returnValue is deprecated.
    useWindowEvent('beforeunload', e => { if (shouldWarn?.() ?? true) e.preventDefault(); }, active);
}
