'use client';

import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { PixelDuck } from '@/components/library/PixelDuck';

/** How long the duck thinks it over. */
const THINK_MS = 1400;

/** Where the bubble's corner points: up at a duck above it, or right at one beside it. */
const TAIL = {
    up: 'left-3 -top-2 w-3 h-2 [clip-path:polygon(0_100%,100%_0,100%_100%)]',
    right: '-right-2 top-3 w-2 h-3 [clip-path:polygon(0_0,100%_100%,0_100%)]',
};

/** What the duck says, in a chat bubble as on Windows Phone: flat, with one pointed corner. */
function Speech({ tail, children }: { tail: keyof typeof TAIL; children: ReactNode }) {
    return (
        <p className="relative w-max px-3.5 py-1.5 bg-accent text-on-accent text-lg font-light">
            <span className={`absolute bg-accent ${TAIL[tail]}`} />
            {children}
        </p>
    );
}

/** The logo. Press it and the duck thinks for a moment, then picks a game. Without `onPick` it's only a logo. */
export function DuckPicker({ onPick }: { onPick?: () => void }) {
    const [thinking, setThinking] = useState(false);

    const decide = useEffectEvent(() => { setThinking(false); onPick?.(); });
    useEffect(() => {
        if (!thinking) return;
        const t = setTimeout(() => decide(), THINK_MS);
        return () => clearTimeout(t);
    }, [thinking]);

    return (
        <div className="relative shrink-0">
            <button
                type="button"
                onClick={() => setThinking(true)}
                disabled={!onPick}
                aria-label="Pick a game for me"
                title={onPick && 'Pick a game for me'}
                data-pad-a="pick a game"
                className="duck-hover block"
            >
                <span className="block md:hidden"><PixelDuck scale={2} /></span>
                <span className="hidden md:block"><PixelDuck scale={3} /></span>
            </button>
            <div role="status" className="absolute left-0 top-full mt-3 z-20 pointer-events-none">
                {thinking && <div className="metro-rise"><Speech tail="up">Hmm...</Speech></div>}
            </div>
        </div>
    );
}

/** On the page of the game it picked, the duck stands up from the bottom edge to say so, and goes again. */
export function DuckVisit({ onDone }: { onDone: () => void }) {
    return (
        <div
            role="status"
            className="duck-visit fixed right-5 md:right-12 bottom-0 z-40 flex items-start gap-4 pointer-events-none select-none"
            onAnimationEnd={e => { if (e.target === e.currentTarget) onDone(); }}
        >
            <Speech tail="right">I pick this one!</Speech>
            <PixelDuck scale={5} />
        </div>
    );
}
