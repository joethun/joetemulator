'use client';

import { memo, useEffect, useSyncExternalStore } from 'react';
import { padNav, type GlyphStyle, type Hint, type HintButton } from '@/lib/gamepad/nav';
import { PadGlyph, type GlyphButton } from '@/components/gamepad/PadGlyph';
import { OnScreenKeyboard } from '@/components/gamepad/OnScreenKeyboard';

/** Controller state for components: whether one is connected, its button labels, and so on. */
export function usePadNav() {
    return useSyncExternalStore(padNav.subscribe, padNav.getSnapshot, padNav.getServerSnapshot);
}

/**
 * Runs controller navigation for the app and draws what goes with it: the
 * button hints along the bottom while a controller is in use, and the
 * on-screen keyboard while it types.
 */
export function GamepadLayer() {
    useEffect(() => padNav.start(), []);
    const pad = usePadNav();
    return (
        <>
            {pad.hints.length > 0 && <ButtonHints hints={pad.hints} glyphs={pad.glyphs} dim={pad.dimHints} />}
            {pad.osk && <OnScreenKeyboard osk={pad.osk} glyphs={pad.glyphs} />}
        </>
    );
}

const HINT_GLYPHS: Record<Exclude<HintButton, 'dpad'>, GlyphButton[]> = {
    a: ['a'], b: ['b'], x: ['x'], y: ['y'], bumpers: ['lb', 'rb'], triggers: ['lt', 'rt'], start: ['start'],
};

/** What each button does here, as on a console's home screen: a strip along the bottom-left. */
const ButtonHints = memo(function ButtonHints({ hints, glyphs, dim }: { hints: readonly Hint[]; glyphs: GlyphStyle; dim: boolean }) {
    return (
        <div
            data-pad-hints
            aria-hidden
            className="fixed left-4 bottom-24 md:bottom-4 z-[90] max-w-[calc(100vw-2rem)] flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 bg-black/85 text-white text-sm pointer-events-none select-none transition-opacity duration-200 metro-rise"
            style={{ opacity: dim ? 0.15 : 1 }}
        >
            {hints.map(h => (
                <span key={h.button} className="flex items-center gap-2">
                    <span className="flex gap-1">
                        {h.button === 'dpad' ? (
                            <span aria-hidden className="inline-flex items-center h-6 px-1.5 border-2 border-current rounded-[3px] text-[10px] leading-none">◀ ▶</span>
                        ) : (
                            HINT_GLYPHS[h.button].map(b => <PadGlyph key={b} button={b} style={glyphs} />)
                        )}
                    </span>
                    <span className="lowercase whitespace-nowrap">{h.label}</span>
                </span>
            ))}
        </div>
    );
});
