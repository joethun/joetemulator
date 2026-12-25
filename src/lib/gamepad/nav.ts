import {
    activeScope, defaultFocus, focusElement, isNavigable, isTextField,
    firstAfter, planMove, planPage, pulse, scrollStep, scrollTargetFor, stepGlides, stopGlides, tablistsIn, tabsOf,
    type Dir, type MovePlan,
} from '@/lib/gamepad/focus';
import {
    deleteBack, insertText, keyAt, moveCaret, moveOsk, oskRows, selectionOf, type OskKey, type OskLayer,
} from '@/lib/gamepad/keyboard';
import { getInputMode, padNavSuspended, setInputMode, subscribeInputMode } from '@/lib/gamepad/state';
import { readPads, type PadView } from '@/lib/gamepad/layout';
import { dropBox, holdBox, steerBox } from '@/lib/box-motion';
import { createListeners } from '@/lib/utils';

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
 *   LB / RB              the page's tabs
 *   LT / RT              the tabs inside them; where there are none, a screenful up or down
 *   Start                the screen's main action (play, add, done…)
 *   right stick          scroll, faster the longer it's held all the way; on a game's page, turn its
 *                        box, unless it's pushed up or down first beside something that scrolls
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

/** Holding a direction (or a trigger that pages) repeats it: after this long… */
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
/** Held there, it speeds up: after this many seconds, over this many more, to this many times as fast.
 *  Some games have hundreds of achievements, half a minute's scrolling at one speed. */
const BOOST_AFTER_S = 0.5;
const BOOST_OVER_S = 1.5;
const BOOST = 6;
/** What counts as held all the way (sticks rarely reach 1). */
const FULL_TILT = 0.75;
/** How fast the right stick looks around a box that's zoomed in on, at full tilt, in pixels a second. */
const PAN_SPEED = 1400;
/** Pushed this far, the stick goes on doing what it's doing, turning or scrolling, until it's let go. */
const STICK_COMMITS = 0.6;
const HINTS_EVERY_MS = 250;
const RESTORE_EVERY_MS = 150;
/** After a bumper switches tabs, focus that lost its place goes to what the new tab shows, for this long. */
const TAB_HINT_MS = 800;

/** A trigger held to page up or down. */
type Page = 'page-up' | 'page-down';

/** Which button labels to show, from the pad's maker. */
export type GlyphStyle = 'xbox' | 'ps' | 'nintendo';

export type HintButton = 'a' | 'b' | 'x' | 'y' | 'bumpers' | 'triggers' | 'start';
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

interface PadNavSnapshot {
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

const firstNavigable = (scope: HTMLElement, selector: string) =>
    [...scope.querySelectorAll(selector)].find(el => isNavigable(el, scope));

class PadNav {
    private listeners = createListeners();
    private snapshot = EMPTY;
    private snapshotKey = '';

    private raf = 0;
    private lastFrame = 0;
    private prevButtons = new Set<number>();
    private held: Dir | Page | null = null;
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
    /** Seconds the right stick has been held all the way. */
    private fullTilt = 0;
    /** The part of a pixel still to scroll: browsers drop it, and on a fast screen a gentle tilt is never more than that. */
    private scrollRest = 0;
    /** The game box being held, and whether the right stick, since it was pushed, turns one. */
    private box: HTMLElement | null = null;
    private stickTurns: boolean | null = null;

    subscribe = this.listeners.subscribe;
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
            this.held = null;
            stopGlides();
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
        const page: Page | null = dir ? null : buttons.has(BTN.lt) ? 'page-up' : buttons.has(BTN.rt) ? 'page-down' : null;
        const held = dir ?? page;

        let fire = false;
        if (held !== this.held) {
            this.held = held;
            this.repeats = 0;
            this.nextRepeat = now + REPEAT_DELAY_MS;
            fire = held !== null;
        } else if (held && now >= this.nextRepeat) {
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
            stopGlides();
            this.closeOsk();
            this.mark(null);
            // A direction still held from the game waits a moment before it moves anything.
            this.nextRepeat = now + REPEAT_DELAY_MS;
            this.publish(null);
            return;
        }
        if (getInputMode() !== 'gamepad') { stopGlides(); this.mark(null); return; }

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
            this.follow(planMove(focused, dir, scope), dir);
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
        } else if (pressed('start')) {
            this.primary(scope);
        } else if (fire && page) {
            // One press, one tab; only paging repeats while held.
            if (!tablistsIn(scope)[1]) this.page(scope, focused, page === 'page-up' ? 'up' : 'down', now);
            else if (pressed('lt') || pressed('rt')) this.switchTab(scope, 1, page === 'page-up' ? -1 : 1, now);
        }

        focused = this.focusIn(scope);
        this.mark(focused);
        const pushed = scrollX !== 0 || scrollY !== 0;
        const turns = this.turnBox(scope, focused, pushed ? [rx, ry] : null, dt, now);
        if (pushed && !turns) this.scroll(scope, focused, scrollX, scrollY, dt, now);
        else this.fullTilt = this.scrollRest = 0;
        stepGlides(dt);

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
        if (!el) this.hold(null);
        if (el === this.marked) return;
        this.marked?.removeAttribute('data-pad-focused');
        el?.setAttribute('data-pad-focused', '');
        this.marked = el;
    }

    private hold(box: HTMLElement | null) {
        if (this.box && this.box !== box) dropBox(this.box);
        this.box = box;
    }

    /** Keep the box of what's focused swaying, and turn the one on a game's page with the right stick. False leaves the stick to scroll. */
    private turnBox(scope: HTMLElement, focused: HTMLElement | null, stick: [number, number] | null, dt: number, now: number): boolean {
        // Zoomed in on one, the stick looks around.
        const zoomed = stick && scope.querySelector('[data-pad-pan]');
        if (zoomed) {
            this.hold(null);
            zoomed.dispatchEvent(new CustomEvent('padpan', { detail: { x: deadzone(stick[0]) * PAN_SPEED * dt, y: deadzone(stick[1]) * PAN_SPEED * dt } }));
            return true;
        }

        const beside = focused?.closest('[data-box-near]')?.querySelector<HTMLElement>('[data-box]') ?? null;
        const near = focused?.querySelector<HTMLElement>('[data-box]') ?? beside;
        const box = scope.querySelector<HTMLElement>('[data-box-near] [data-box]');

        let turns = false;
        if (!stick) this.stickTurns = null;
        else if (box) {
            const [x, y] = stick;
            turns = this.stickTurns ?? (!!beside || Math.abs(x) > Math.abs(y) || !this.scroller(scope, focused, true, now));
            if (Math.hypot(x, y) > STICK_COMMITS) this.stickTurns = turns;
        }

        const held = turns ? box : near;
        this.hold(held);
        if (held && turns && stick) steerBox(held, { x: stick[0], y: stick[1] });
        else if (held) holdBox(held, null);
        return turns;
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
                const el = firstNavigable(scope, `[data-pad-id="${CSS.escape(id)}"]`);
                if (el) return el;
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

    private page(scope: HTMLElement, focused: HTMLElement | null, dir: 'up' | 'down', now: number) {
        const scroller = this.scroller(scope, focused, true, now);
        if (scroller) this.follow(planPage(focused, dir, scroller, scope), dir);
    }

    private follow(plan: MovePlan, dir: Dir) {
        if (plan?.kind === 'scroll') scrollStep(plan.container, dir, plan.by);
        else if (plan) focusElement(plan.target);
    }

    private press(el: HTMLElement) {
        if (el.hasAttribute('data-pad-stop')) return;
        if (isTextField(el)) { this.openOsk(el); return; }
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
        const field = firstNavigable(scope, '[data-pad-search]') ?? null;
        if (!isTextField(field)) return;
        focusElement(field);
        this.openOsk(field);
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
        const target = firstNavigable(scope, '[data-pad-start]');
        if (!target) return;
        pulse(target);
        target.click();
    }

    private scroll(scope: HTMLElement, focused: HTMLElement | null, sx: number, sy: number, dt: number, now: number) {
        const vertical = Math.abs(sy) >= Math.abs(sx);
        const tilt = vertical ? sy : sx;
        this.fullTilt = Math.abs(tilt) >= FULL_TILT ? this.fullTilt + dt : 0;
        const el = this.scroller(scope, focused, vertical, now);
        if (!el) return;
        stopGlides();
        const boost = 1 + (BOOST - 1) * Math.min(1, Math.max(0, this.fullTilt - BOOST_AFTER_S) / BOOST_OVER_S);
        const by = tilt * SCROLL_SPEED * boost * dt + this.scrollRest;
        const whole = Math.trunc(by);
        this.scrollRest = by - whole;
        if (whole) el.scrollBy({ [vertical ? 'top' : 'left']: whole, behavior: 'instant' });
    }

    /** What the right stick and the triggers scroll. Finding it means reading styles, so it's kept for a moment. */
    private scroller(scope: HTMLElement, focused: HTMLElement | null, vertical: boolean, now: number): Element | null {
        const cache = this.scrollCache;
        if (cache && cache.vertical === vertical && now < cache.until && (!cache.el || cache.el.isConnected)) return cache.el;
        const el = scrollTargetFor(scope, focused, vertical);
        this.scrollCache = { el, vertical, until: now + 300 };
        return el;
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
            hints = hintsFor(scope, focused, () => !!this.scroller(scope, focused, true, performance.now()));
            dimHints = underHints(focused);
        }
        const key = JSON.stringify([connected, this.glyphs, hints, dimHints, osk]);
        if (key === this.snapshotKey) return;
        this.snapshotKey = key;
        this.snapshot = { connected, glyphs: this.glyphs, hints, dimHints, osk };
        this.listeners.emit();
    }
}

/** The buttons that do something here, and what. */
function hintsFor(scope: HTMLElement, focused: HTMLElement | null, scrolls: () => boolean): Hint[] {
    const hints: Hint[] = [];
    if (focused) {
        const a = focused.dataset.padA ?? (
            focused.hasAttribute('data-pad-stop') ? ''
                : isTextField(focused) ? 'type'
                    : focused.getAttribute('role') === 'switch' ? 'toggle'
                        : 'select');
        if (a) hints.push({ button: 'a', label: a });
        if (focused.dataset.padX) hints.push({ button: 'x', label: focused.dataset.padX });
    }

    const clearsSearch = isTextField(focused) && !!focused.value && focused.hasAttribute('data-pad-search');
    const back = clearsSearch ? 'clear' : (focused ?? scope).closest<HTMLElement>('[data-pad-back]')?.dataset.padBack;
    if (back) hints.push({ button: 'b', label: back });

    const search = firstNavigable(scope, '[data-pad-search]');
    if (search && search !== focused) hints.push({ button: 'y', label: 'search' });

    const lists = tablistsIn(scope);
    if (lists.length > 0) hints.push({ button: 'bumpers', label: 'tabs' });
    if (lists.length > 1) hints.push({ button: 'triggers', label: 'sections' });
    else if (scrolls()) hints.push({ button: 'triggers', label: 'page' });

    const primary = firstNavigable(scope, '[data-pad-start]');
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
