'use client';

import type { CSSProperties, ReactNode } from 'react';
import type { Part } from '@/lib/ra/controller-shapes';
import type { GamepadSource } from '@/lib/ra/input';
import { stagger } from '@/components/emulator/shared';

export interface PadButton {
    id: number;
    label: string;
}

/** What a tile shows and does for one button. */
interface TileState {
    /** The bound key or pad input, compact; null when unbound. */
    binding: string | null;
    listening: boolean;
    onListen: () => void;
    onClear: () => void;
}

const ARROW: Record<string, string> = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' };
const SHORT: Record<string, string> = {
    TRIANGLE: '△', SQUARE: '□', CROSS: '✕', CIRCLE: '○',
    'B (TRIGGER)': 'B', 'INSERT COIN': 'COIN', 'OPTION 1': 'OPT 1', 'OPTION 2': 'OPT 2', Microphone: 'MIC',
};

/** A tile's short name: arrows for directions, "1" for "BUTTON 1", what's printed on it. */
function shortName(label: string): string {
    const dir = /(UP|DOWN|LEFT|RIGHT)$/.exec(label);
    if (dir) return ARROW[dir[1]];
    const numbered = /^BUTTON (\d+)/.exec(label);
    if (numbered) return numbered[1];
    return SHORT[label] ?? label;
}

/** Tiles between two parts, at least. */
const APART = 0.6;
/** A tile and the gap after it, in rem: as big as the panel has room for, and as leaves everything this tall. */
const SMALLEST = 2.5;
const BIGGEST = 5.25;
const HEIGHT = 27.25;
/** Around what's in an outline, and for a name under it, in rem. */
const PADDING = 1.25;
const CAPTION = 1.5;

const right = (p: Part) => Math.max(...[...p.spots.map(s => s.x + 1), ...p.screens.map(s => s.x + s.w)]);
const bottom = (p: Part) => Math.max(...[...p.spots.map(s => s.y + 1), ...p.screens.map(s => s.y + s.h)]);
const top = (p: Part) => Math.min(...[...p.spots, ...p.marks, ...p.screens].map(s => s.y));

const tiles = (n: number) => `calc(${+n.toFixed(3)} * var(--tile))`;
const place = ({ x, y, w = 1, h = 1 }: { x: number; y: number; w?: number; h?: number }, from: number): CSSProperties => ({
    left: tiles(x), top: tiles(y - from), width: `calc(${w} * var(--tile) - 0.25rem)`, height: `calc(${h} * var(--tile) - 0.25rem)`,
});

interface ControllerLayoutProps {
    buttons: readonly PadButton[];
    /** Where they are, from controller-shapes.ts. */
    shape: readonly Part[];
    tile: (button: PadButton) => TileState;
}

/**
 * The bindable buttons, each where it is on the real controller. Its parts keep
 * their shape and spread out over the width of the panel, which is the
 * container it goes by. Where they don't fit side by side, as on a phone, they
 * go under each other.
 */
export function ControllerLayout({ buttons, shape, tile }: ControllerLayoutProps) {
    const byId = new Map(buttons.map(b => [b.id, b]));
    const placed = new Set(shape.flatMap(p => p.spots.map(s => s.id)));
    const extra = buttons.filter(b => !placed.has(b.id));
    // None of them should be missing from the shape, but it's better out of place than not there.
    const parts: readonly Part[] = extra.length ? [...shape, { spots: extra.map(({ id }, x) => ({ id, x, y: 0 })), marks: [], screens: [] }] : shape;
    const order = parts.flatMap(p => p.spots.map(s => s.id));

    // Things of their own each have an outline, or else it's one around them all.
    const several = parts.some(p => p.held);
    const across = parts.reduce((sum, p) => sum + right(p), 0) + (parts.length - 1) * APART;
    const down = Math.max(...parts.map(p => bottom(p) - (several ? top(p) : 0)));
    const chrome = 2 * PADDING * (several ? parts.filter(p => p.held).length : 1) + 0.25;
    const biggest = Math.min(BIGGEST, (HEIGHT - 2 * PADDING - (several ? CAPTION : 0)) / down);
    // Under each other, there's still the widest to fit.
    const smallest = `min(${SMALLEST}rem, (100cqw - ${2 * PADDING + 0.25}rem) / ${Math.max(...parts.map(right))})`;
    /** Zero where the parts are under each other, and `size` where they're side by side. */
    const abreast = (size: string) => `clamp(0px, (100cqw - ${across * SMALLEST + chrome}rem) * 9999, ${size})`;

    return (
        <div
            className={`flex flex-wrap justify-evenly gap-y-6 ${several ? 'items-center' : 'items-start border border-line'}`}
            style={{
                '--tile': `clamp(${smallest}, (100cqw - ${chrome}rem) / ${+across.toFixed(3)}, ${biggest.toFixed(3)}rem)`,
                columnGap: tiles(APART),
                padding: several ? undefined : `${PADDING}rem`,
            } as CSSProperties}
        >
            {parts.map((p, i) => {
                const from = top(p);
                const onlyScreen = !p.spots.length;
                const size = { width: tiles(right(p)), height: tiles(bottom(p) - from) };
                return (
                    <figure key={i} className="flex flex-col items-center gap-2" style={several ? undefined : { marginTop: abreast(tiles(from)) }}>
                        <div className={p.held ? 'border border-line' : ''} style={p.held ? { padding: `${PADDING}rem` } : undefined}>
                            <div
                                className={`relative ${onlyScreen ? 'overflow-hidden' : ''}`}
                                style={onlyScreen ? { width: abreast(size.width), height: abreast(size.height) } : size}
                            >
                                {p.screens.map((s, k) => <div key={k} aria-hidden className="absolute border border-line" style={place(s, from)} />)}
                                {p.marks.map(m => (
                                    <span key={`${m.text}-${m.x}-${m.y}`} aria-hidden className="absolute flex items-center justify-center text-center text-subtle leading-tight" style={{ ...place(m, from), fontSize: 'max(0.55rem, calc(var(--tile) * 0.17))' }}>
                                        {m.text}
                                    </span>
                                ))}
                                {p.spots.map(s => {
                                    const button = byId.get(s.id);
                                    return button && (
                                        <ControlTile key={s.id} button={button} name={s.name} state={tile(button)} idx={order.indexOf(s.id)} style={place(s, from)} />
                                    );
                                })}
                            </div>
                        </div>
                        {p.name && <figcaption className="text-xs text-subtle">{p.name}</figcaption>}
                    </figure>
                );
            })}
        </div>
    );
}

/** How big a name can be on a tile, by its longest word. */
function nameSize(name: string): number {
    const longest = Math.max(...name.split(/[ -]/).map(word => word.length));
    return longest <= 2 ? 0.3 : longest === 3 ? 0.24 : longest <= 6 ? 0.18 : 0.155;
}

/** One button: its name over what it's bound to. Click to rebind, right-click (a controller's X) to clear. */
function ControlTile({ button, name = shortName(button.label), state, idx, style }: {
    button: PadButton; name?: string; state: TileState; idx: number; style: CSSProperties;
}) {
    const { binding, listening } = state;
    const look = listening
        ? 'bg-accent text-on-accent'
        : binding
            ? 'pad-hover bg-surface hover:bg-hover pad-focus:bg-hover'
            : 'pad-hover border-2 border-dashed border-line text-subtle hover:border-fg pad-focus:border-fg';
    return (
        <button
            type="button"
            onClick={state.onListen}
            onContextMenu={e => { e.preventDefault(); state.onClear(); }}
            data-pad-a="change"
            data-pad-x={binding ? 'clear' : undefined}
            aria-label={`${button.label}: ${listening ? 'waiting for input' : binding ?? 'unbound'}`}
            title={button.label}
            className={`absolute px-0.5 flex flex-col items-center justify-center gap-1 text-center transition-colors metro-enter ${look}`}
            style={{ ...style, animationDelay: stagger(idx, 0.015) }}
        >
            <span className="font-semibold leading-none" style={{ fontSize: `max(0.5rem, calc(var(--tile) * ${nameSize(name)}))` }}>{name}</span>
            <span className="leading-none opacity-75 max-w-full break-all" style={{ fontSize: 'clamp(0.55rem, calc(var(--tile) * 0.19), 0.875rem)' }}>
                {listening ? 'press…' : binding ?? 'none'}
            </span>
        </button>
    );
}

/** A grid of controls that aren't on the pad (hotkeys): a name and its binding. */
export function BindingCard({ title, children, idx }: { title: string; children: ReactNode; idx: number }) {
    return (
        <div className="bg-surface p-4 flex flex-col gap-3 metro-enter" style={{ animationDelay: stagger(idx) }}>
            <p className="text-lg font-light lowercase leading-tight">{title}</p>
            {children}
        </div>
    );
}

const KEY_NAMES: Record<string, string> = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    Space: 'Space', Enter: 'Enter', NumpadEnter: 'Num ⏎', Escape: 'Esc', Tab: 'Tab', Backspace: 'Bksp',
    ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl',
    AltLeft: 'L Alt', AltRight: 'R Alt', MetaLeft: 'L Meta', MetaRight: 'R Meta',
    Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
    BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`',
    CapsLock: 'Caps', Delete: 'Del', Insert: 'Ins', PageUp: 'PgUp', PageDown: 'PgDn',
};

/** A KeyboardEvent code as a few characters: "KeyZ" → "Z", "ArrowUp" → "↑". */
export function compactKey(code: string | undefined): string | null {
    if (!code) return null;
    if (KEY_NAMES[code]) return KEY_NAMES[code];
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
    return code;
}

// Names for the browser's standard gamepad mapping (laid out like an Xbox pad).
const PAD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'LS', 'RS', 'D↑', 'D↓', 'D←', 'D→', 'Home'];
const PAD_AXES = [['LS←', 'LS→'], ['LS↑', 'LS↓'], ['RS←', 'RS→'], ['RS↑', 'RS↓']];

/** A pad input as a few characters: button 0 → "A", axis 1 negative → "LS↑". */
export function padName(s: GamepadSource): string {
    if (s.kind === 'button') return PAD_BUTTONS[s.index] ?? `#${s.index}`;
    return PAD_AXES[s.axis]?.[s.sign > 0 ? 1 : 0] ?? `Axis ${s.axis}${s.sign > 0 ? '+' : '−'}`;
}

/** A hotkey's pad button index as a name, or null when unbound. */
export function padButtonName(index: number | undefined): string | null {
    return typeof index === 'number' && index >= 0 ? (PAD_BUTTONS[index] ?? `#${index}`) : null;
}
