import { useEffect } from 'react';
import { addPlayTime } from '@/lib/library/play-time';

/** How often time is put down, so little is lost if the browser is closed or crashes. */
const EVERY_MS = 15_000;

/** Count the time a game is played for: while it's `playing`, and the page can be seen. */
export function usePlayTimer(gameId: number | undefined, playing: boolean): void {
    useEffect(() => {
        if (gameId === undefined || !playing) return;
        let since = performance.now();
        let counting = !document.hidden;

        const count = () => {
            const now = performance.now();
            // A computer that slept in between wasn't played on.
            if (counting) addPlayTime(gameId, Math.min(now - since, EVERY_MS * 2) / 1000);
            since = now;
            counting = !document.hidden;
        };

        const timer = setInterval(count, EVERY_MS);
        document.addEventListener('visibilitychange', count);
        // Leaving a game reloads the page.
        window.addEventListener('pagehide', count);
        return () => {
            count();
            clearInterval(timer);
            document.removeEventListener('visibilitychange', count);
            window.removeEventListener('pagehide', count);
        };
    }, [gameId, playing]);
}
