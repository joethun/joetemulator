import type { Dir } from '@/lib/gamepad/focus';

/** The on-screen keyboard's two layers: letters and numbers, and symbols. */
export type OskLayer = 'letters' | 'symbols';

export type OskKey =
    | { kind: 'char'; char: string; span: 1 }
    | { kind: 'shift' | 'layer' | 'space' | 'backspace' | 'done'; span: number };

/** Every row is this many columns wide; wide keys span several. */
export const OSK_COLS = 10;

const LETTERS = ['1234567890', 'qwertyuiop', 'asdfghjkl@', 'zxcvbnm_.-'];
const SYMBOLS = ['1234567890', '!@#$%^&*()', '-_=+[]{};:', '\'",./?\\|~`'];

const BOTTOM: OskKey[] = [
    { kind: 'shift', span: 2 },
    { kind: 'layer', span: 2 },
    { kind: 'space', span: 3 },
    { kind: 'backspace', span: 1 },
    { kind: 'done', span: 2 },
];

export function oskRows(layer: OskLayer, shift: boolean): OskKey[][] {
    const upper = shift && layer === 'letters';
    const chars = (layer === 'letters' ? LETTERS : SYMBOLS).map(row =>
        [...row].map((c): OskKey => ({ kind: 'char', char: upper ? c.toUpperCase() : c, span: 1 })),
    );
    return [...chars, BOTTOM];
}

/** The key covering column `col` of a row, with the first and last column it covers. */
export function keyAt(row: OskKey[], col: number): { key: OskKey; start: number; end: number } {
    let start = 0;
    for (const key of row) {
        const end = start + key.span - 1;
        if (col <= end) return { key, start, end };
        start = end + 1;
    }
    const key = row[row.length - 1];
    return { key, start: OSK_COLS - key.span, end: OSK_COLS - 1 };
}

/** The cursor after a move: across a row it wraps, key by key; up and down keep the column. */
export function moveOsk(rows: OskKey[][], row: number, col: number, dir: Dir): { row: number; col: number } {
    switch (dir) {
        case 'up': return { row: Math.max(0, row - 1), col };
        case 'down': return { row: Math.min(rows.length - 1, row + 1), col };
        case 'left': {
            const { start } = keyAt(rows[row], col);
            return { row, col: keyAt(rows[row], start === 0 ? OSK_COLS - 1 : start - 1).start };
        }
        case 'right': {
            const { end } = keyAt(rows[row], col);
            return { row, col: end >= OSK_COLS - 1 ? 0 : end + 1 };
        }
    }
}

// ---------- Editing a text field the way typing would ----------

/**
 * Set a field's text so React's onChange sees it: through the prototype's
 * setter (React watches the element's own), then an input event.
 */
function setFieldValue(input: HTMLInputElement, value: string) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The caret, or selection. Some input types have none; then it's the end. */
export function selectionOf(input: HTMLInputElement): [number, number] {
    const end = input.value.length;
    try { return [input.selectionStart ?? end, input.selectionEnd ?? end]; }
    catch { return [end, end]; }
}

export function setCaret(input: HTMLInputElement, at: number) {
    try { input.setSelectionRange(at, at); } catch { /* no caret on this type */ }
}

export function insertText(input: HTMLInputElement, text: string) {
    const [start, end] = selectionOf(input);
    const value = input.value.slice(0, start) + text + input.value.slice(end);
    if (input.maxLength >= 0 && value.length > input.maxLength) return;
    setFieldValue(input, value);
    setCaret(input, start + text.length);
}

export function deleteBack(input: HTMLInputElement) {
    const [start, end] = selectionOf(input);
    if (start === end && start === 0) return;
    const from = start === end ? start - 1 : start;
    setFieldValue(input, input.value.slice(0, from) + input.value.slice(end));
    setCaret(input, from);
}

export function moveCaret(input: HTMLInputElement, step: number) {
    const [start] = selectionOf(input);
    setCaret(input, Math.max(0, Math.min(input.value.length, start + step)));
}
