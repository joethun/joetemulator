'use client';

import type { ReactNode } from 'react';
import { ANALOG_BASE, type GamepadSource } from '@/lib/ra/input';
import { stagger } from '@/components/emulator/shared';

export interface PadButton {
    id: number;
    label: string;
    group?: string;
}

/** What a tile shows and does for one button. */
interface TileState {
    /** The bound key or pad input, compact; null when unbound. */
    binding: string | null;
    listening: boolean;
    onListen: () => void;
    onClear: () => void;
}

type Cluster = 'dpad' | 'face' | 'lstick' | 'rstick';

// Where each RetroPad button sits on a modern controller: a cell in a 3x3
// cluster (column, row). Every system's buttons map onto the RetroPad, so the
// layout shows where a button lands on the pad you're binding to.
const SPOTS: Record<number, { cluster: Cluster; col: number; row: number }> = {
    4: { cluster: 'dpad', col: 2, row: 1 },
    6: { cluster: 'dpad', col: 1, row: 2 },
    7: { cluster: 'dpad', col: 3, row: 2 },
    5: { cluster: 'dpad', col: 2, row: 3 },
    9: { cluster: 'face', col: 2, row: 1 },
    1: { cluster: 'face', col: 1, row: 2 },
    8: { cluster: 'face', col: 3, row: 2 },
    0: { cluster: 'face', col: 2, row: 3 },
    [ANALOG_BASE + 3]: { cluster: 'lstick', col: 2, row: 1 },
    [ANALOG_BASE + 1]: { cluster: 'lstick', col: 1, row: 2 },
    [ANALOG_BASE + 0]: { cluster: 'lstick', col: 3, row: 2 },
    [ANALOG_BASE + 2]: { cluster: 'lstick', col: 2, row: 3 },
    [ANALOG_BASE + 7]: { cluster: 'rstick', col: 2, row: 1 },
    [ANALOG_BASE + 5]: { cluster: 'rstick', col: 1, row: 2 },
    [ANALOG_BASE + 4]: { cluster: 'rstick', col: 3, row: 2 },
    [ANALOG_BASE + 6]: { cluster: 'rstick', col: 2, row: 3 },
};
const SHOULDERS_LEFT = [12, 10];
const SHOULDERS_RIGHT = [11, 13];
const MIDDLE = [2, 3];
const STICK_CLICKS = [14, 15];

const ARROW: Record<string, string> = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' };

/** A tile's short name: arrows for directions, "1" for "BUTTON 1", and so on. */
function shortName(label: string): string {
    const dir = /(UP|DOWN|LEFT|RIGHT)$/.exec(label);
    if (dir) return ARROW[dir[1]];
    const numbered = /^BUTTON (\d+)/.exec(label);
    if (numbered) return numbered[1];
    if (label === 'INSERT COIN') return 'COIN';
    if (/^microphone$/i.test(label)) return 'MIC';
    return label;
}

/** A direction cluster's caption from its labels: "STICK UP" → "stick", plain "UP" → the fallback. */
function clusterCaption(buttons: PadButton[], fallback: string): string {
    const label = buttons[0]?.label ?? '';
    if (!/(UP|DOWN|LEFT|RIGHT)$/.test(label)) return fallback;
    const prefix = label.replace(/\s*(UP|DOWN|LEFT|RIGHT)$/, '').trim();
    return prefix ? prefix.toLowerCase() : fallback;
}

interface ControllerLayoutProps {
    buttons: readonly PadButton[];
    tile: (button: PadButton) => TileState;
}

/**
 * The bindable buttons laid out like a controller: shoulders along the top,
 * d-pad left, face buttons right, start and select between them, sticks
 * below. Anything that doesn't sit on a pad (a coin slot, a microphone) goes
 * in a row of its own.
 */
export function ControllerLayout({ buttons, tile }: ControllerLayoutProps) {
    const byId = new Map(buttons.filter(b => b.group !== 'Other').map(b => [b.id, b]));
    const other = buttons.filter(b => b.group === 'Other' || !(b.id in SPOTS || [...SHOULDERS_LEFT, ...SHOULDERS_RIGHT, ...MIDDLE, ...STICK_CLICKS].includes(b.id)));
    const pick = (ids: number[]) => ids.map(id => byId.get(id)).filter((b): b is PadButton => !!b);
    const inCluster = (c: Cluster) => [...byId.values()].filter(b => SPOTS[b.id]?.cluster === c);

    const left = pick(SHOULDERS_LEFT);
    const right = pick(SHOULDERS_RIGHT);
    // The order the tiles come in: by cluster, then the shoulders and the rest.
    const order = [
        ...inCluster('dpad'), ...inCluster('face'), ...pick(MIDDLE), ...inCluster('lstick'), ...inCluster('rstick'),
        ...pick(STICK_CLICKS), ...left, ...right, ...other,
    ];
    const renderTile = (b: PadButton) => <ControlTile key={b.id} button={b} state={tile(b)} idx={order.indexOf(b)} />;
    const renderCluster = (c: Cluster, fallback: string) => {
        const items = inCluster(c);
        if (!items.length) return null;
        return (
            <figure className="flex flex-col items-center gap-2">
                <div className="grid grid-cols-[repeat(3,2.5rem)] grid-rows-[repeat(3,2.5rem)] sm:grid-cols-[repeat(3,4rem)] sm:grid-rows-[repeat(3,4rem)] gap-1">
                    {items.map(b => (
                        <div key={b.id} style={{ gridColumn: SPOTS[b.id].col, gridRow: SPOTS[b.id].row }}>
                            {renderTile(b)}
                        </div>
                    ))}
                </div>
                <figcaption className="text-xs text-subtle lowercase">{clusterCaption(items, fallback)}</figcaption>
            </figure>
        );
    };
    const row = (items: PadButton[], caption?: string) => items.length ? (
        <figure className="flex flex-col items-center gap-2">
            <div className="flex gap-1">{items.map(renderTile)}</div>
            {caption && <figcaption className="text-xs text-subtle lowercase">{caption}</figcaption>}
        </figure>
    ) : null;

    const dpad = renderCluster('dpad', 'd-pad');
    const face = renderCluster('face', 'buttons');
    const middle = row(pick(MIDDLE));
    const lstick = renderCluster('lstick', 'left stick');
    const rstick = renderCluster('rstick', 'right stick');
    const clicks = row(pick(STICK_CLICKS), 'stick clicks');

    return (
        // Framed like the body of a pad, so the clusters read as one controller.
        <div className="flex flex-col gap-6 sm:gap-8 max-w-[44rem] border border-line px-3 py-5 sm:px-8 sm:py-8">
            {(left.length > 0 || right.length > 0) && (
                <div className="flex justify-between gap-4">
                    {row(left, 'left shoulder') ?? <span />}
                    {row(right, 'right shoulder') ?? <span />}
                </div>
            )}
            {(dpad || face || middle) && (
                <div className="grid grid-cols-2 sm:grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-6">
                    <div className="justify-self-start">{dpad}</div>
                    <div className="order-3 col-span-2 sm:order-none sm:col-span-1 justify-self-center">{middle}</div>
                    <div className="order-2 sm:order-none justify-self-end">{face}</div>
                </div>
            )}
            {(lstick || rstick || clicks) && (
                <div className="grid grid-cols-2 sm:grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-6">
                    <div className="justify-self-start">{lstick}</div>
                    <div className="order-3 col-span-2 sm:order-none sm:col-span-1 justify-self-center">{clicks}</div>
                    <div className="order-2 sm:order-none justify-self-end">{rstick}</div>
                </div>
            )}
            {other.length > 0 && <div className="flex justify-start">{row(other, 'other')}</div>}
        </div>
    );
}

/** One button: its name over what it's bound to. Click to rebind, right-click (a controller's X) to clear. */
function ControlTile({ button, state, idx }: { button: PadButton; state: TileState; idx: number }) {
    const name = shortName(button.label);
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
            className={`w-10 h-10 sm:w-16 sm:h-16 px-0.5 flex flex-col items-center justify-center gap-1 text-center transition-colors metro-enter ${look}`}
            style={{ animationDelay: stagger(idx, 0.015) }}
        >
            <span className={`${name.length > 3 ? 'text-[9px] sm:text-xs' : 'text-sm sm:text-xl'} font-semibold leading-none`}>{name}</span>
            <span className="text-[9px] sm:text-xs leading-none opacity-75 max-w-full break-all">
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
