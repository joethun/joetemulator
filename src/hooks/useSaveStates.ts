import { useLiveQuery } from '@/hooks/useLiveQuery';
import { fetchStates, subscribeSaves, type SaveState } from '@/lib/saves/store';

/** A game's saves, newest first, kept up to date. Undefined until they're read. */
export const useSaveStates = (gameName: string): SaveState[] | undefined => useLiveQuery(
    gameName,
    () => fetchStates(gameName).catch((e): SaveState[] => {
        console.error('reading saves failed:', e);
        return [];
    }),
    changed => subscribeSaves(name => { if (name === gameName) changed(); }),
);
