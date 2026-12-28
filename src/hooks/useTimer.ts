import { useEffect, useState } from 'react';


interface Timer {
    /** Schedule `fn`, replacing any pending run. */
    set: (fn: () => void, ms: number) => void;
    /** Cancel a pending run. Safe to call when nothing is scheduled. */
    clear: () => void;
}

function createTimer(): Timer {
    let pending: ReturnType<typeof setTimeout> | undefined;
    const clear = () => clearTimeout(pending);
    return {
        clear,
        set: (fn, ms) => {
            clear();
            pending = setTimeout(fn, ms);
        },
    };
}

/**
 * One setTimeout slot scoped to the component: re-arming cancels the previous
 * run and unmounting cancels whatever is pending, so callbacks can never fire
 * against a dead component. It stays the same between renders.
 */
export function useTimer(): Timer {
    const [timer] = useState(createTimer);
    useEffect(() => timer.clear, [timer]);
    return timer;
}
