import {
    activeScope, cycleSelect, defaultFocus, focusElement, isNavigable, isTextField,
    firstAfter, planMove, pulse, scrollStep, scrollTargetFor, tablistsIn, tabsOf,
    type Dir,
} from '@/lib/gamepad/focus';
import {
    deleteBack, insertText, keyAt, moveCaret, moveOsk, oskRows, selectionOf, type OskKey, type OskLayer,
} from '@/lib/gamepad/keyboard';
import { getInputMode, padNavSuspended, setInputMode, subscribeInputMode } from '@/lib/gamepad/state';
import { readPads, type PadView } from '@/lib/gamepad/layout';

/**
 * Controller navigation for the whole frontend. Reads every connected pad
 * as one (standard mapping) and drives real DOM focus, so everything a
 * keyboard can reach a controller can too:
 *
 *   d-pad / left stick   move focus, by position on screen
 *   A                    press the focused thing (type, for a text field)
 *   B                    back: the Escape key, which every panel already handles
 *   X                    the secondary action a right-click does (a game's page, clearing a binding)
 *   Y                    search, where there's a search box
 *   LB / RB              the page's tabs; LT / RT the tabs inside them
 *   Start                the screen's main action (play, add, done…)
 *   right stick          scroll
 *
 * While a game is being played or a binding is listening (padNavSuspended),
 * the pad belongs to them and this only keeps track of what's held.
 *
 * A button press read through getGamepads() counts as user activation in
 * Chrome and Firefox, so presses act within the same frame: file pickers,
 * full screen and new tabs all open from the controller.
 */

const BTN = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8, start: 9 } as const;
const DPAD: [number, Dir][] = [[12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];

/** Holding a direction repeats it: after this long… */
const REPEAT_DELAY_MS = 380;
/** …this often, and after a few repeats, faster. */
const REPEAT_MS = 110;
const REPEAT_FAST_MS = 60;
const FAST_AFTER = 6;
/** The left stick counts as a direction past STICK_ON and lets go under STICK_OFF. */
const STICK_ON = 0.55;
const STICK_OFF = 0.35;
const SCROLL_DEADZONE = 0.2;
/** Right-stick scroll speed at full tilt, in pixels a second. */
const SCROLL_SPEED = 1600;
const HINTS_EVERY_MS = 250;
const RESTORE_EVERY_MS = 150;
/** After a bumper switches tabs, focus that lost its place goes to what the new tab shows, for this long. */
const TAB_HINT_MS = 800;

/** Which button labels to show, from the pad's maker. */
export type GlyphStyle = 'xbox' | 'ps' | 'nintendo';

export type HintButton = 'a' | 'b' | 'x' | 'y' | 'bumpers' | 'triggers' | 'start' | 'dpad';
export interface Hint { button: HintButton; label: string }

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

export interface PadNavSnapshot {
    /** A controller is connected (and has been pressed, which browsers require first). */
    connected: boolean;
    glyphs: GlyphStyle;
    /** What the buttons do here; empty hides the hints. */
    hints: readonly Hint[];
    /** The focused element is under the hints, so they fade. */
    dimHints: boolean;
    osk: OskView | null;
}

const EMPTY: PadNavSnapshot = { connected: false, glyphs: 'xbox', hints: [], dimHints: false, osk: null };

interface Osk {
    input: HTMLInputElement;
    /** The field's own inputmode, put back on close. */
    inputMode: string | null;
    onBlur: () => void;
    layer: OskLayer;
    shift: boolean;
    row: number;
    col: number;
}

function glyphStyle(id: string): GlyphStyle {
    // Xbox first: its pads are also called "Wireless Controller", as DualShock 4s are.
    if (/045e|xbox|xinput/i.test(id)) return 'xbox';
    if (/054c|playstation|dualsense|dualshock|wireless controller/i.test(id)) return 'ps';
    if (/057e|nintendo|switch|pro controller|joy-?con/i.test(id)) return 'nintendo';
    return 'xbox';
}

const deadzone = (v: number) => (Math.abs(v) < SCROLL_DEADZONE ? 0 : Math.sign(v) * ((Math.abs(v) - SCROLL_DEADZONE) / (1 - SCROLL_DEADZONE)) ** 2);

class PadNav {
    private listeners = new Set<() => void>();
    private snapshot = EMPTY;
    private snapshotKey = '';

    private raf = 0;
    private lastFrame = 0;
    private prevButtons = new Set<number>();
    private heldDir: Dir | null = null;
    private stickDir: Dir | null = null;
    private nextRepeat = 0;
    private repeats = 0;
    private glyphs: GlyphStyle = 'xbox';

    private scope: HTMLElement | null = null;
    /** The element wearing data-pad-focused, which is what CSS draws controller focus from (globals.css). */
    private marked: HTMLElement | null = null;
    /** The element each layer last had focused, to go back to. */
    private memory = new WeakMap<HTMLElement, HTMLElement>();
    /** Recently focused data-pad-id values, newest first: a library tile is a
     *  new element each time the library mounts, but keeps its id. */
    private history: string[] = [];
    private tabHint: { list: Element; until: number } | null = null;
    private osk: Osk | null = null;
    private hintsAt = 0;
    private restoreAt = 0;
    private scrollCache: { el: Element | null; vertical: boolean; until: number } | null = null;

    subscribe = (cb: () => void) => {
        this.listeners.add(cb);
        return () => { this.listeners.delete(cb); };
    };
    getSnapshot = () => this.snapshot;
    getServerSnapshot = () => EMPTY;

    /** Start listening. Returns the cleanup. */
    start = (): (() => void) => {
        const onConnect = () => this.ensureLoop();
        const toPointer = (e: Event) => { if (e.isTrusted) setInputMode('pointer'); };
        // Browsers send a still mousemove when the page scrolls under the cursor.
        const onMouseMove = (e: MouseEvent) => { if (e.isTrusted && (e.movementX || e.movementY)) setInputMode('pointer'); };
        const onKeyDown = (e: KeyboardEvent) => { if (e.isTrusted) setInputMode('keyboard'); };
        const pointerEvents = ['pointerdown', 'wheel', 'touchstart', 'dragenter'] as const;

        window.addEventListener('gamepadconnected', onConnect);
        window.addEventListener('mousemove', onMouseMove, true);
        window.addEventListener('keydown', onKeyDown, true);
        for (const type of pointerEvents) window.addEventListener(type, toPointer, { capture: true, passive: true });
        const unsubscribeMode = subscribeInputMode(() => {
            if (getInputMode() !== 'gamepad') {
                this.closeOsk();
                this.mark(null);
            }
            this.publish(this.scope);
        });
        this.ensureLoop();

        return () => {
            window.removeEventListener('gamepadconnected', onConnect);
            window.removeEventListener('mousemove', onMouseMove, true);
            window.removeEventListener('keydown', onKeyDown, true);
            for (const type of pointerEvents) window.removeEventListener(type, toPointer, true);
            unsubscribeMode();
            cancelAnimationFrame(this.raf);
            this.raf = 0;
            this.mark(null);
        };
    };

    /** Connected pads, in the standard layout (see layout.ts). */
    private pads(): PadView[] {
        return readPads().filter((p): p is PadView => !!p);
    }

    private ensureLoop() {
        if (!this.raf && this.pads().length) this.raf = requestAnimationFrame(this.tick);
    }

    private tick = (now: number) => {
        const pads = this.pads();
        if (!pads.length) {
            // Unplugged: stop polling until a pad says hello again.
            this.raf = 0;
            this.lastFrame = 0;
            this.prevButtons.clear();
            this.heldDir = null;
            this.closeOsk();
            this.mark(null);
            if (getInputMode() === 'gamepad') setInputMode('pointer');
            this.publish(null);
            return;
        }
        this.raf = requestAnimationFrame(this.tick);
        const dt = this.lastFrame ? Math.min(0.05, (now - this.lastFrame) / 1000) : 0;
        this.lastFrame = now;

        // ----- Read every pad as one -----
        const buttons = new Set<number>();
        let lx = 0, ly = 0, rx = 0, ry = 0;
        let used: PadView | null = null;
        for (const pad of pads) {
            for (let i = 0; i < pad.buttons.length; i++) {
                const b = pad.buttons[i];
                if (!(b.pressed || b.value > 0.5)) continue;
                buttons.add(i);
                if (!this.prevButtons.has(i)) used = pad;
            }
            const [ax = 0, ay = 0] = pad.axes;
            if (Math.hypot(ax, ay) > Math.hypot(lx, ly)) { lx = ax; ly = ay; }
            // On a raw pad that couldn't be translated, axes 2 and 3 can be triggers resting at -1.
            if (pad.mapping === 'standard') {
                const [, , bx = 0, by = 0] = pad.axes;
                if (Math.hypot(bx, by) > Math.hypot(rx, ry)) { rx = bx; ry = by; }
            }
            if (Math.max(Math.abs(ax), Math.abs(ay)) > STICK_ON) used ??= pad;
        }
        const fresh = new Set([...buttons].filter(i => !this.prevButtons.has(i)));
        this.prevButtons = buttons;

        // Direction: the d-pad, else the left stick.
        let dir: Dir | null = null;
        for (const [i, d] of DPAD) if (buttons.has(i)) { dir = d; break; }
        if (Math.max(Math.abs(lx), Math.abs(ly)) < (this.stickDir ? STICK_OFF : STICK_ON)) this.stickDir = null;
        else this.stickDir = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 'right' : 'left') : (ly > 0 ? 'down' : 'up');
        dir ??= this.stickDir;

        let fire = false;
        if (dir !== this.heldDir) {
            this.heldDir = dir;
            this.repeats = 0;
            this.nextRepeat = now + REPEAT_DELAY_MS;
            fire = dir !== null;
        } else if (dir && now >= this.nextRepeat) {
            this.repeats++;
            this.nextRepeat = now + (this.repeats > FAST_AFTER ? REPEAT_FAST_MS : REPEAT_MS);
            fire = true;
        }

        const scrollX = deadzone(rx);
        const scrollY = deadzone(ry);
        const activity = fresh.size > 0 || fire || scrollX !== 0 || scrollY !== 0;
        if (used) this.glyphs = glyphStyle(used.id);
        if (activity) setInputMode('gamepad');

        // ----- The pad belongs to a game or a binding -----
        if (padNavSuspended()) {
            this.closeOsk();
            this.mark(null);
            // A direction still held from the game waits a moment before it moves anything.
            this.nextRepeat = now + REPEAT_DELAY_MS;
            this.publish(null);
            return;
        }
        if (getInputMode() !== 'gamepad') { this.mark(null); return; }

        // ----- Keep focus somewhere sensible -----
        const scope = activeScope();
        if (scope !== this.scope) {
            this.scope = scope;
            this.hintsAt = 0;
            this.scrollCache = null;
        }
        if (this.osk && (!this.osk.input.isConnected || !scope.contains(this.osk.input))) this.closeOsk();

        let focused = this.focusIn(scope);
        if (focused) this.remember(scope, focused);
        else if (activity || now >= this.restoreAt) {
            this.restoreAt = now + RESTORE_EVERY_MS;
            // A press that only brings focus back does nothing else.
            if (this.restore(scope, now)) { this.publish(scope); return; }
        }

        // ----- Act -----
        const pressed = (b: keyof typeof BTN) => fresh.has(BTN[b]);
        if (this.osk) {
            this.oskInput(pressed, fire ? dir : null);
        } else if (fire && dir && focused) {
            this.move(focused, dir, scope);
        } else if (pressed('a') && focused) {
            this.press(focused);
        } else if (pressed('b')) {
            this.back(scope, focused);
        } else if (pressed('x') && focused) {
            this.secondary(focused);
        } else if (pressed('y')) {
            this.search(scope);
        } else if (pressed('lb') || pressed('rb')) {
            this.switchTab(scope, 0, pressed('rb') ? 1 : -1, now);
        } else if (pressed('lt') || pressed('rt')) {
            this.switchTab(scope, 1, pressed('rt') ? 1 : -1, now);
        } else if (pressed('start')) {
            this.primary(scope);
        }

        focused = this.focusIn(scope);
        this.mark(focused);
        if (scrollX || scrollY) this.scroll(scope, focused, scrollX, scrollY, dt, now);

        if (activity || now >= this.hintsAt) {
            this.hintsAt = now + HINTS_EVERY_MS;
            this.publish(scope);
        }
    };

    // ---------- Focus ----------

    private focusIn(scope: HTMLElement): HTMLElement | null {
        const el = document.activeElement;
        return isNavigable(el, scope) ? el : null;
    }

    private mark(el: HTMLElement | null) {
        if (el === this.marked) return;
        this.marked?.removeAttribute('data-pad-focused');
        el?.setAttribute('data-pad-focused', '');
        this.marked = el;
    }

    private remember(scope: HTMLElement, el: HTMLElement) {
        this.memory.set(scope, el);
        const id = el.dataset.padId;
        if (id && this.history[0] !== id) this.history = [id, ...this.history.filter(x => x !== id)].slice(0, 16);
    }

    /** Put focus back: where this layer last had it, or the same item remounted,
     *  or the start of what a bumper just switched to, or where the layer starts. */
    private restore(scope: HTMLElement, now: number): HTMLElement | null {
        const remembered = this.memory.get(scope);
        const fromHistory = () => {
            for (const id of this.history) {
                const el = scope.querySelector(`[data-pad-id="${CSS.escape(id)}"]`);
                if (isNavigable(el, scope)) return el;
            }
            return null;
        };
        const hint = this.tabHint;
        const fromTab = () => (hint && now < hint.until && hint.list.isConnected ? firstAfter(hint.list, scope) : null);
        const target = (isNavigable(remembered ?? null, scope) ? remembered! : null)
            ?? fromHistory()
            ?? fromTab()
            ?? defaultFocus(scope);
        if (target) focusElement(target, false);
        return target;
    }

    private move(focused: HTMLElement, dir: Dir, scope: HTMLElement) {
        // A drop-down's choice changes with left and right.
        if (focused instanceof HTMLSelectElement && (dir === 'left' || dir === 'right')) {
            cycleSelect(focused, dir === 'right' ? 1 : -1, false);
            return;
        }
        const plan = planMove(focused, dir, scope);
        if (!plan) return;
        if (plan.kind === 'scroll') {
            scrollStep(plan.container, dir, plan.by);
            return;
        }
        focusElement(plan.target);
    }

    private press(el: HTMLElement) {
        if (isTextField(el)) { this.openOsk(el); return; }
        if (el instanceof HTMLSelectElement) { cycleSelect(el, 1, true); return; }
        pulse(el);
        if (el instanceof HTMLButtonElement || el instanceof HTMLAnchorElement || el instanceof HTMLInputElement) {
            el.click();
            return;
        }
        // role="button" tiles act on Enter (on touch screens a click only selects them).
        const enter = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
        el.dispatchEvent(enter);
        if (!enter.defaultPrevented) el.click();
    }

    /** Back is Escape, which panels, menus and the page already answer. */
    private back(scope: HTMLElement, focused: HTMLElement | null) {
        const target = focused ?? scope;
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    }

    /** What right-click does, where an element says it does something (data-pad-x). */
    private secondary(el: HTMLElement) {
        if (!el.dataset.padX) return;
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true, button: 2,
            clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
        }));
    }

    private search(scope: HTMLElement) {
        const field = [...scope.querySelectorAll('[data-pad-search]')].find(el => isNavigable(el, scope));
        if (!isTextField(field ?? null)) return;
        focusElement(field as HTMLInputElement);
        this.openOsk(field as HTMLInputElement);
    }

    /** Step through a pivot: level 0 is the outermost in the layer, 1 the one inside it. Wraps, as pivots do.
     *  If what had focus goes with the old tab, focus starts on what the new one shows. */
    private switchTab(scope: HTMLElement, level: number, step: number, now: number) {
        const list = tablistsIn(scope)[level];
        if (!list) return;
        const tabs = tabsOf(list, scope);
        const at = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
        const next = tabs[(at + step + tabs.length) % tabs.length];
        pulse(next);
        next.click();
        this.tabHint = { list, until: now + TAB_HINT_MS };
    }

    /** Start presses the screen's main action (data-pad-start). */
    private primary(scope: HTMLElement) {
        const target = [...scope.querySelectorAll('[data-pad-start]')].find(el => isNavigable(el, scope));
        if (!target) return;
        pulse(target);
        target.click();
    }

    private scroll(scope: HTMLElement, focused: HTMLElement | null, sx: number, sy: number, dt: number, now: number) {
        const vertical = Math.abs(sy) >= Math.abs(sx);
        // Finding the scroller means reading styles, so it's kept for a moment.
        const cache = this.scrollCache;
        const fresh = cache && cache.vertical === vertical && now < cache.until && (!cache.el || cache.el.isConnected);
        const el = fresh ? cache.el : scrollTargetFor(scope, focused, vertical);
        if (!fresh) this.scrollCache = { el, vertical, until: now + 300 };
        if (!el) return;
        const by = (vertical ? sy : sx) * SCROLL_SPEED * dt;
        el.scrollBy({ [vertical ? 'top' : 'left']: by, behavior: 'instant' });
    }

    // ---------- On-screen keyboard ----------

    private openOsk(input: HTMLInputElement) {
        if (input.readOnly || input.disabled) return;
        this.closeOsk();
        const inputMode = input.getAttribute('inputmode');
        // Keep a phone's own keyboard from opening over this one.
        input.setAttribute('inputmode', 'none');
        if (document.activeElement !== input) focusElement(input);
        const end = input.value.length;
        try { input.setSelectionRange(end, end); } catch { /* no caret on this type */ }
        const onBlur = () => this.closeOsk();
        input.addEventListener('blur', onBlur);
        this.osk = { input, inputMode, onBlur, layer: 'letters', shift: false, row: 1, col: 0 };
        this.publish(this.scope);
    }

    private closeOsk() {
        const osk = this.osk;
        if (!osk) return;
        this.osk = null;
        osk.input.removeEventListener('blur', osk.onBlur);
        if (osk.inputMode === null) osk.input.removeAttribute('inputmode');
        else osk.input.setAttribute('inputmode', osk.inputMode);
        this.publish(this.scope);
    }

    private oskInput(pressed: (b: keyof typeof BTN) => boolean, dir: Dir | null) {
        const osk = this.osk!;
        const { input } = osk;
        const rows = oskRows(osk.layer, osk.shift);
        if (dir) Object.assign(osk, moveOsk(rows, osk.row, osk.col, dir));
        else if (pressed('a')) this.pressKey(keyAt(rows[osk.row], osk.col).key);
        else if (pressed('b') || pressed('start')) { this.closeOsk(); return; }
        else if (pressed('x')) deleteBack(input);
        else if (pressed('y')) insertText(input, ' ');
        else if (pressed('lb')) moveCaret(input, -1);
        else if (pressed('rb')) moveCaret(input, 1);
        else if (pressed('lt')) osk.shift = !osk.shift;
        else if (pressed('rt')) osk.layer = osk.layer === 'letters' ? 'symbols' : 'letters';
        this.publish(this.scope);
    }

    private pressKey(key: OskKey) {
        const osk = this.osk!;
        switch (key.kind) {
            case 'char':
                insertText(osk.input, key.char);
                // Shift is for one letter, as on a phone.
                if (osk.layer === 'letters') osk.shift = false;
                break;
            case 'shift': osk.shift = !osk.shift; break;
            case 'layer': osk.layer = osk.layer === 'letters' ? 'symbols' : 'letters'; break;
            case 'space': insertText(osk.input, ' '); break;
            case 'backspace': deleteBack(osk.input); break;
            case 'done': this.closeOsk(); break;
        }
    }

    private oskView(): OskView {
        const { input, layer, shift, row, col } = this.osk!;
        const [caret] = selectionOf(input);
        const text = input.type === 'password' ? '•'.repeat(input.value.length) : input.value;
        return {
            label: input.getAttribute('aria-label') || input.placeholder || 'text',
            before: text.slice(0, caret),
            after: text.slice(caret),
            layer, shift, row, col,
        };
    }

    // ---------- What the UI shows ----------

    private publish(scope: HTMLElement | null) {
        const connected = this.raf !== 0;
        const showing = connected && getInputMode() === 'gamepad' && !padNavSuspended();
        let hints: Hint[] = [];
        let dimHints = false;
        let osk: OskView | null = null;
        if (showing && this.osk) osk = this.oskView();
        else if (showing && scope) {
            const focused = this.focusIn(scope);
            hints = hintsFor(scope, focused);
            dimHints = underHints(focused);
        }
        const key = JSON.stringify([connected, this.glyphs, hints, dimHints, osk]);
        if (key === this.snapshotKey) return;
        this.snapshotKey = key;
        this.snapshot = { connected, glyphs: this.glyphs, hints, dimHints, osk };
        this.listeners.forEach(l => l());
    }
}

/** The buttons that do something here, and what. */
function hintsFor(scope: HTMLElement, focused: HTMLElement | null): Hint[] {
    const hints: Hint[] = [];
    if (focused instanceof HTMLSelectElement) hints.push({ button: 'dpad', label: 'change' });
    if (focused) {
        const a = focused.dataset.padA ?? (
            isTextField(focused) ? 'type'
                : focused instanceof HTMLSelectElement ? 'next'
                    : focused.getAttribute('role') === 'switch' ? 'toggle'
                        : 'select');
        if (a) hints.push({ button: 'a', label: a });
        if (focused.dataset.padX) hints.push({ button: 'x', label: focused.dataset.padX });
    }

    const clearsSearch = isTextField(focused) && !!focused.value && focused.hasAttribute('data-pad-search');
    const back = clearsSearch ? 'clear' : (focused ?? scope).closest<HTMLElement>('[data-pad-back]')?.dataset.padBack;
    if (back) hints.push({ button: 'b', label: back });

    const search = [...scope.querySelectorAll('[data-pad-search]')].find(el => isNavigable(el, scope));
    if (search && search !== focused) hints.push({ button: 'y', label: 'search' });

    const lists = tablistsIn(scope);
    if (lists.length > 0) hints.push({ button: 'bumpers', label: 'tabs' });
    if (lists.length > 1) hints.push({ button: 'triggers', label: 'sections' });

    const primary = [...scope.querySelectorAll<HTMLElement>('[data-pad-start]')].find(el => isNavigable(el, scope));
    if (primary && primary !== focused) hints.push({ button: 'start', label: primary.dataset.padStart || 'go' });

    return hints;
}

function underHints(focused: HTMLElement | null): boolean {
    const bar = document.querySelector('[data-pad-hints]');
    if (!bar || !focused) return false;
    const a = bar.getBoundingClientRect();
    const b = focused.getBoundingClientRect();
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export const padNav = new PadNav();
