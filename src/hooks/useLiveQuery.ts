import { useEffect, useEffectEvent, useState } from 'react';

/**
 * What `read` gives for `key`, read again each time `subscribe` says it has
 * changed. Undefined until the first read for that key is done.
 */
export function useLiveQuery<T>(key: string, read: () => Promise<T>, subscribe: (changed: () => void) => () => void): T | undefined {
    const [loaded, setLoaded] = useState<{ key: string; value: T } | null>(null);
    const readNow = useEffectEvent(read);
    const listen = useEffectEvent(subscribe);

    useEffect(() => {
        // Only the last read started counts, as an earlier one can finish after it.
        let latest = 0;
        const refresh = async () => {
            const started = ++latest;
            const value = await readNow();
            if (started === latest) setLoaded({ key, value });
        };
        void refresh();
        const unsubscribe = listen(() => { void refresh(); });
        return () => { latest = -1; unsubscribe(); };
    }, [key]);

    return loaded?.key === key ? loaded.value : undefined;
}
