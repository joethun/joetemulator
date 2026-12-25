'use client';

import { useEffect, useState, type ReactNode } from 'react';

/** How long each face of a live tile shows before the next slides up. */
const INTERVAL_MS = 6000;
/** The first flip waits this long, plus a little more for each tile after the first. */
const FIRST_FLIP_MS = 2500;
const TILE_OFFSET_MS = 1100;

/**
 * What a live tile shows, filling the box it's in. With more than one face it
 * slides the next one up every few seconds, as Start-screen tiles do (and holds
 * still for people who've asked for reduced motion). `idx` is the tile's place
 * among the others, so they don't all turn at once.
 */
export function LiveFaces({ faces, idx }: { faces: ReactNode[]; idx: number }) {
    const n = faces.length;
    const step = useLiveStep(n > 1, FIRST_FLIP_MS + idx * TILE_OFFSET_MS);
    return (
        <div className="absolute inset-0 overflow-hidden">
            {/* Keys follow the step, so the face that was showing keeps its element
                and swaps its animation from sliding in to sliding out. */}
            {step > 0 && n > 1 && (
                <div key={step - 1} className="absolute inset-0" aria-hidden style={{ animation: 'live-out 0.8s var(--ease-metro) forwards' }}>
                    {faces[(step - 1) % n]}
                </div>
            )}
            <div key={step} className="absolute inset-0" style={step > 0 && n > 1 ? { animation: 'live-in 0.8s var(--ease-metro) both' } : undefined}>
                {faces[step % n]}
            </div>
        </div>
    );
}

function useLiveStep(enabled: boolean, delayMs: number) {
    const [step, setStep] = useState(0);
    useEffect(() => {
        if (!enabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        let interval: ReturnType<typeof setInterval> | undefined;
        const first = setTimeout(() => {
            setStep(s => s + 1);
            interval = setInterval(() => setStep(s => s + 1), INTERVAL_MS);
        }, delayMs);
        return () => {
            clearTimeout(first);
            clearInterval(interval);
        };
    }, [enabled, delayMs]);
    return step;
}
