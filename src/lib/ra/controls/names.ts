// Keys and pad inputs in a few characters, to show what's bound.

import type { GamepadSource } from '@/lib/ra/controls/bindings';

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

/** A controller's name, without the technical part browsers add. */
export function shortenGamepadId(id: string): string {
    const cleaned = id.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    return cleaned.length > 32 ? cleaned.slice(0, 31) + '…' : cleaned;
}
