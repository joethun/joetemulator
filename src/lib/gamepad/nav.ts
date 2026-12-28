import { dropBox, holdBox, steerBox } from '@/lib/boxes/motion';
import {
    activeScope, defaultFocus, firstAfter, firstNavigable, focusElement, isNavigable, isTextField, planMove, planPage, pulse,
    tablistsIn, tabsOf, type MovePlan,
} from '@/lib/gamepad/focus';
import { hintsFor, underHints, type Hint } from '@/lib/gamepad/hints';
import { readPads, type PadView } from '@/lib/gamepad/layout';
import { OnScreenKeyboard, type OskView } from '@/lib/gamepad/osk';
import { PadReader, type GlyphStyle } from '@/lib/gamepad/pad-reader';
import { scrollStep, scrollTargetFor, stepGlides, stopGlides, type Dir } from '@/lib/gamepad/scroll';
import { getInputMode, padNavSuspended, setInputMode, setRing, subscribeInputMode } from '@/lib/gamepad/state';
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

const deadzone = (v: number) => (Math.abs(v) < SCROLL_DEADZONE ? 0 : Math.sign(v) * ((Math.abs(v) - SCROLL_DEADZONE) / (1 - SCROLL_DEADZONE)) ** 2);

class PadNav {
    private listeners = createListeners();
    private snapshot = EMPTY;
    private snapshotKey = '';

    private raf = 0;
    private lastFrame = 0;
    private readonly reader = new PadReader();

    private scope: HTMLElement | null = null;
    /** The element wearing data-pad-focused, which is what CSS draws controller focus from (globals.css). */
    private marked: HTMLElement | null = null;
    /** The element each layer last had focused, to go back to. */
    private memory = new WeakMap<HTMLElement, HTMLElement>();
    /** Recently focused data-pad-id values, newest first: a library tile is a
     *  new element each time the library mounts, but keeps its id. */
    private history: string[] = [];
    private tabHint: { list: Element; until: number } | null = null;
    private osk: OnScreenKeyboard | null = null;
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
        // Once everything else has seen it: a game can have Tab as one of its buttons.
        const onTab = (e: KeyboardEvent) => {
            if (e.isTrusted && e.key === 'Tab' && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.altKey) setRing(true);
        };
        const onPress = (e: Event) => { if (e.isTrusted) setRing(false); };

        const listening = new AbortController();
        const { signal } = listening;
        const capture = { capture: true, passive: true, signal };
        window.addEventListener('gamepadconnected', onConnect, { signal });
        window.addEventListener('mousemove', onMouseMove, capture);
        window.addEventListener('keydown', onKeyDown, capture);
        window.addEventListener('keydown', onTab, { signal });
        window.addEventListener('pointerdown', onPress, capture);
        for (const type of ['pointerdown', 'wheel', 'touchstart', 'dragenter'] as const) window.addEventListener(type, toPointer, capture);
        const unsubscribeMode = subscribeInputMode(() => {
            if (getInputMode() !== 'gamepad') {
                this.closeOsk();
                this.mark(null);
            }
            this.publish(this.scope);
        });
        this.ensureLoop();

        return () => {
            listening.abort();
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
            this.reader.reset();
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

        const { pressed, anyPressed, dir, page, fire, rightStick } = this.reader.read(pads, now);
        const scrollX = deadzone(rightStick[0]);
        const scrollY = deadzone(rightStick[1]);
        const pushed = scrollX !== 0 || scrollY !== 0;
        const activity = anyPressed || fire || pushed;
        if (activity) setInputMode('gamepad');

        // ----- The pad belongs to a game or a binding -----
        if (padNavSuspended()) {
            stopGlides();
            this.closeOsk();
            this.mark(null);
            // A direction still held from the game waits a moment before it moves anything.
            this.reader.holdOff(now);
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
        if (this.osk) {
            this.osk.handle(pressed, fire ? dir : null);
            this.publish(scope);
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
            if (!tablistsIn(scope)[1]) this.page(scope, focused, page, now);
            else if (pressed('lt') || pressed('rt')) this.switchTab(scope, 1, page === 'up' ? -1 : 1, now);
        }

        focused = this.focusIn(scope);
        this.mark(focused);
        const turns = this.turnBox(scope, focused, pushed ? rightStick : null, dt, now);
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

    private openOsk(input: HTMLInputElement) {
        if (input.readOnly || input.disabled) return;
        this.closeOsk();
        this.osk = new OnScreenKeyboard(input, () => {
            this.osk = null;
            this.publish(this.scope);
        });
        this.publish(this.scope);
    }

    private closeOsk() { this.osk?.close(); }

    // ---------- What the UI shows ----------

    private publish(scope: HTMLElement | null) {
        const connected = this.raf !== 0;
        const showing = connected && getInputMode() === 'gamepad' && !padNavSuspended();
        let hints: Hint[] = [];
        let dimHints = false;
        let osk: OskView | null = null;
        if (showing && this.osk) osk = this.osk.view();
        else if (showing && scope) {
            const focused = this.focusIn(scope);
            hints = hintsFor(scope, focused, () => !!this.scroller(scope, focused, true, performance.now()));
            dimHints = underHints(focused);
        }
        const key = JSON.stringify([connected, this.reader.glyphs, hints, dimHints, osk]);
        if (key === this.snapshotKey) return;
        this.snapshotKey = key;
        this.snapshot = { connected, glyphs: this.reader.glyphs, hints, dimHints, osk };
        this.listeners.emit();
    }
}

export const padNav = new PadNav();
