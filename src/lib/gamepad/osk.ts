import { focusElement } from '@/lib/gamepad/focus';
import { deleteBack, insertText, keyAt, moveCaret, moveOsk, oskRows, selectionOf, type OskKey, type OskLayer } from '@/lib/gamepad/keyboard';
import type { Button } from '@/lib/gamepad/pad-reader';
import type { Dir } from '@/lib/gamepad/scroll';

/** What the on-screen keyboard shows. */
export interface OskView {
    label: string;
    /** The text either side of the caret (dots for a password). */
    before: string;
    after: string;
    layer: OskLayer;
    shift: boolean;
    row: number;
    col: number;
}

/** The on-screen keyboard, open on a text field, driven by the controller. */
export class OnScreenKeyboard {
    private layer: OskLayer = 'letters';
    private shift = false;
    private row = 1;
    private col = 0;
    /** The field's own inputmode, put back on close. */
    private readonly inputMode: string | null;
    private readonly listening = new AbortController();

    /** `onClose` is called however it closes. */
    constructor(readonly input: HTMLInputElement, private readonly onClose: () => void) {
        this.inputMode = input.getAttribute('inputmode');
        // Keep a phone's own keyboard from opening over this one.
        input.setAttribute('inputmode', 'none');
        if (document.activeElement !== input) focusElement(input);
        const end = input.value.length;
        try { input.setSelectionRange(end, end); } catch { /* no caret on this type */ }
        input.addEventListener('blur', () => this.close(), { signal: this.listening.signal });
    }

    close(): void {
        if (this.listening.signal.aborted) return;
        this.listening.abort();
        if (this.inputMode === null) this.input.removeAttribute('inputmode');
        else this.input.setAttribute('inputmode', this.inputMode);
        this.onClose();
    }

    /** Take a frame's input: a direction to move in, or else a button. */
    handle(pressed: (button: Button) => boolean, dir: Dir | null): void {
        const { input } = this;
        const rows = oskRows(this.layer, this.shift);
        if (dir) ({ row: this.row, col: this.col } = moveOsk(rows, this.row, this.col, dir));
        else if (pressed('a')) this.pressKey(keyAt(rows[this.row], this.col).key);
        else if (pressed('b') || pressed('start')) this.close();
        else if (pressed('x')) deleteBack(input);
        else if (pressed('y')) insertText(input, ' ');
        else if (pressed('lb')) moveCaret(input, -1);
        else if (pressed('rb')) moveCaret(input, 1);
        else if (pressed('lt')) this.shift = !this.shift;
        else if (pressed('rt')) this.switchLayer();
    }

    private switchLayer(): void { this.layer = this.layer === 'letters' ? 'symbols' : 'letters'; }

    private pressKey(key: OskKey): void {
        switch (key.kind) {
            case 'char':
                insertText(this.input, key.char);
                // Shift is for one letter, as on a phone.
                if (this.layer === 'letters') this.shift = false;
                break;
            case 'shift': this.shift = !this.shift; break;
            case 'layer': this.switchLayer(); break;
            case 'space': insertText(this.input, ' '); break;
            case 'backspace': deleteBack(this.input); break;
            case 'done': this.close(); break;
        }
    }

    view(): OskView {
        const { input, layer, shift, row, col } = this;
        const [caret] = selectionOf(input);
        const text = input.type === 'password' ? '•'.repeat(input.value.length) : input.value;
        return {
            label: input.getAttribute('aria-label') || input.placeholder || 'text',
            before: text.slice(0, caret),
            after: text.slice(caret),
            layer, shift, row, col,
        };
    }
}
