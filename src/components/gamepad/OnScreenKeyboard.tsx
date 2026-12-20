'use client';

import { memo } from 'react';
import { keyAt, oskRows, type OskKey } from '@/lib/gamepad/keyboard';
import type { GlyphStyle, OskView } from '@/lib/gamepad/nav';
import { PadGlyph, type GlyphButton } from '@/components/gamepad/PadGlyph';

function keyLabel(key: OskKey, layer: OskView['layer']): string {
    switch (key.kind) {
        case 'char': return key.char;
        case 'shift': return '⇧ shift';
        case 'layer': return layer === 'letters' ? '&123' : 'abc';
        case 'space': return 'space';
        case 'backspace': return '⌫';
        case 'done': return 'done';
    }
}

/**
 * Typing with a controller: a keyboard docked along the bottom edge, the
 * field's text shown above the keys (so it reads even when the field is
 * under the keyboard). Driven by padNav; the pointer doesn't use it.
 */
export const OnScreenKeyboard = memo(function OnScreenKeyboard({ osk, glyphs }: { osk: OskView; glyphs: GlyphStyle }) {
    const rows = oskRows(osk.layer, osk.shift);
    const current = keyAt(rows[osk.row], osk.col).key;
    const legend: [GlyphButton[], string][] = [
        [['x'], 'delete'],
        [['y'], 'space'],
        [['lb', 'rb'], 'move cursor'],
        [['lt'], 'shift'],
        [['rt'], osk.layer === 'letters' ? 'symbols' : 'letters'],
        [['start'], 'done'],
        [['b'], 'close'],
    ];

    return (
        <div
            data-pad-skip
            aria-hidden
            className="fixed inset-x-0 bottom-0 z-[95] bg-surface text-fg border-t-2 border-accent pointer-events-none select-none pb-[env(safe-area-inset-bottom)]"
            style={{ animation: 'osk-in 0.35s var(--ease-metro) both' }}
        >
            <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-4 pb-5 flex flex-col gap-3">
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-subtle truncate">{osk.label}</p>
                <div className="h-11 px-3 flex items-center bg-white text-black text-lg">
                    {/* Long text keeps its end, by the caret, in view. */}
                    <span className="min-w-0 overflow-hidden flex justify-end"><span className="whitespace-pre shrink-0">{osk.before}</span></span>
                    <span className="w-0.5 h-6 bg-accent shrink-0 animate-pulse" />
                    <span className="min-w-0 overflow-hidden whitespace-pre">{osk.after}</span>
                </div>
                <div className="grid grid-cols-10 gap-1">
                    {rows.map((row, r) => row.map((key, i) => {
                        const on = r === osk.row && key === current;
                        const latched = key.kind === 'shift' && osk.shift;
                        return (
                            <div
                                key={`${r}-${i}`}
                                style={{ gridColumn: `span ${key.span}` }}
                                className={`h-10 sm:h-12 flex items-center justify-center ${key.kind === 'char' ? 'text-lg' : 'text-sm font-semibold lowercase'} ${on ? 'bg-accent text-on-accent' : 'bg-page'} ${latched && !on ? 'text-accent' : ''}`}
                            >
                                {keyLabel(key, osk.layer)}
                            </div>
                        );
                    }))}
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                    {legend.map(([buttons, label]) => (
                        <span key={label} className="flex items-center gap-2">
                            <span className="flex gap-1">{buttons.map(b => <PadGlyph key={b} button={b} style={glyphs} />)}</span>
                            <span className="lowercase">{label}</span>
                        </span>
                    ))}
                </div>
            </div>
        </div>
    );
});
