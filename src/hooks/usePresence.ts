import { useEffect, useState } from 'react';

/**
 * Keeps something on screen while its closing animation runs: `shown` is `value`
 * while there is one, and stays what it was, with `isClosing`, for `closeMs`
 * after there no longer is. `value` can be a plain "it's open". Pass one that
 * stays the same between renders, not one made during them.
 */
export function usePresence<T>(value: T | null | undefined | false, closeMs = 200) {
    const [shown, setShown] = useState<T | null>(null);
    const current = value || null;
    if (current !== null && current !== shown) setShown(current);
    const isClosing = shown !== null && current === null;

    useEffect(() => {
        if (!isClosing) return;
        const t = setTimeout(() => setShown(null), closeMs);
        return () => clearTimeout(t);
    }, [isClosing, closeMs]);

    return { shown, isClosing };
}
