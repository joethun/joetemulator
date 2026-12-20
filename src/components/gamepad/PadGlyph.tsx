import type { GlyphStyle } from '@/lib/gamepad/nav';

export type GlyphButton = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'start' | 'select';

/**
 * What each button is called on the pad in hand. The standard mapping goes
 * by position, so on a Nintendo pad the bottom button ("a" here) is B.
 */
const LABELS: Record<GlyphStyle, Record<GlyphButton, string>> = {
    xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', start: '☰', select: '⧉' },
    ps: { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', start: 'options', select: 'share' },
    nintendo: { a: 'B', b: 'A', x: 'Y', y: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', start: '+', select: '−' },
};

const FACE = new Set<GlyphButton>(['a', 'b', 'x', 'y']);

/** A controller button as it's printed on the pad: face buttons round, the rest small plates. */
export function PadGlyph({ button, style }: { button: GlyphButton; style: GlyphStyle }) {
    const face = FACE.has(button);
    return (
        <span
            aria-hidden
            className={`inline-flex items-center justify-center shrink-0 border-2 border-current font-semibold leading-none ${face ? 'w-6 h-6 rounded-full text-xs' : 'h-6 min-w-6 px-1.5 rounded-[3px] text-[11px]'}`}
        >
            {LABELS[style][button]}
        </span>
    );
}

/** The name to use in a sentence ("hold share + options"). */
export function padButtonLabel(button: GlyphButton, style: GlyphStyle): string {
    if (style === 'xbox' && button === 'start') return 'menu';
    if (style === 'xbox' && button === 'select') return 'view';
    return LABELS[style][button];
}
