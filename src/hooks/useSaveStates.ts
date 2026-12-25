import { useEffect, useState } from 'react';
import { fetchStates, subscribeSaves, type SaveState } from '@/lib/savestates';

/** A game's saves, newest first, kept up to date. Null until they're read. */
export function useSaveStates(gameName: string): SaveState[] | null {
    const [loaded, setLoaded] = useState<{ gameName: string; saves: SaveState[] } | null>(null);

    useEffect(() => {
        // Only the last read started counts, as an earlier one can finish after it.
        let latest = 0;
        const refresh = async () => {
            const read = ++latest;
            const saves = await fetchStates(gameName).catch(e => {
                console.error('reading saves failed:', e);
                return [];
            });
            if (read === latest) setLoaded({ gameName, saves });
        };
        void refresh();
        const unsubscribe = subscribeSaves(changed => { if (changed === gameName) void refresh(); });
        return () => { latest = -1; unsubscribe(); };
    }, [gameName]);

    return loaded?.gameName === gameName ? loaded.saves : null;
}
