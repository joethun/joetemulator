/**
 * Spatial focus for controller navigation: which layer of the page is on top,
 * what in it can take focus, and which of those lies in a given direction.
 *
 * Markers components can put on elements:
 *  - data-pad-stop: focusable by the controller though not by Tab (a list row to read).
 *    A does nothing on it.
 *  - data-pad-skip: never focused by the controller, nor anything inside it.
 *  - data-autofocus: where focus starts when a layer opens.
 *  - data-pad-default: a region (the main content) where focus starts otherwise.
 *  - data-pad-nodefault: not where focus starts (a back button in a header).
 *  - data-pad-layer: a layer of its own while it's there, as a modal dialog is (a dropdown's list).
 */

import {
    canScrollToward, isRoot, isVertical, restingView, reducedMotion, reveal, scrollChain, viewport, type Box, type Dir,
} from '@/lib/gamepad/scroll';

const FOCUSABLE = 'a[href], button, input, textarea, [tabindex], [data-pad-stop]';
const LAYER = '[aria-modal="true"], [data-pad-layer]';
const TEXT_TYPES = new Set(['text', 'search', 'password', 'email', 'url', 'tel']);

export function isTextField(el: Element | null): el is HTMLInputElement {
    return el instanceof HTMLInputElement && TEXT_TYPES.has(el.type);
}

function isShown(el: HTMLElement): boolean {
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
}

/**
 * Whether the controller can put focus on el inside scope. Tab headers are
 * left out: the bumpers and triggers switch them, as on a console, so
 * focus stays in the content.
 */
export function isNavigable(el: Element | null, scope: Element): el is HTMLElement {
    return isAvailable(el, scope) && el.getAttribute('role') !== 'tab';
}

/** Whether el is on screen and usable inside scope (tab headers included). */
function isAvailable(el: Element | null, scope: Element): el is HTMLElement {
    if (!(el instanceof HTMLElement) || el === scope || !el.isConnected || !scope.contains(el)) return false;
    if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') return false;
    if (el instanceof HTMLInputElement && (el.type === 'hidden' || el.type === 'file')) return false;
    if (el.tabIndex < 0 && !el.hasAttribute('data-pad-stop')) return false;
    if (el.closest('[inert], [aria-hidden="true"], [data-pad-skip]')) return false;
    // Inside a dialog over this layer (one on its way out, say), it belongs to that dialog.
    const layer = el.closest(LAYER);
    if (layer && layer !== scope && scope.contains(layer)) return false;
    return isShown(el);
}

function candidatesIn(scope: HTMLElement): HTMLElement[] {
    return [...scope.querySelectorAll(FOCUSABLE)].filter((el): el is HTMLElement => isNavigable(el, scope));
}

/** The first element for a selector that the controller can go to. */
export const firstNavigable = (scope: HTMLElement, selector: string) =>
    [...scope.querySelectorAll(selector)].find(el => isNavigable(el, scope));

/** z-indexes on the way down to el, outermost first. */
function zPath(el: Element): number[] {
    const path: number[] = [];
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
        const z = parseInt(getComputedStyle(n).zIndex, 10);
        if (!Number.isNaN(z)) path.unshift(z);
    }
    return path;
}

/** Positive when layer a is drawn over layer b. */
function compareLayers(a: Element, b: Element): number {
    const za = zPath(a);
    const zb = zPath(b);
    for (let i = 0; i < Math.max(za.length, zb.length); i++) {
        const d = (za[i] ?? 0) - (zb[i] ?? 0);
        if (d) return d;
    }
    // Same stacking: the later one paints on top.
    return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1;
}

/**
 * The layer the controller moves around in: the topmost open dialog (a panel,
 * the in-game menu, a message) or dropdown, or the page when none is open. Dialogs
 * on their way out (data-closing) no longer count.
 */
export function activeScope(): HTMLElement {
    const layers = [...document.querySelectorAll<HTMLElement>(LAYER)]
        .filter(el => !el.closest('[data-closing]') && isShown(el));
    if (!layers.length) return document.body;
    return layers.reduce((top, el) => (compareLayers(el, top) > 0 ? el : top));
}

/** Where focus goes when a layer opens, or when what had it disappears. */
export function defaultFocus(scope: HTMLElement): HTMLElement | null {
    const all = candidatesIn(scope);
    const auto = all.find(el => el.hasAttribute('data-autofocus'));
    if (auto) return auto;
    return firstOf(all);
}

/** The first of these to start on: in the main content if any are, and not a text field or a header's back button. */
function firstOf(all: HTMLElement[]): HTMLElement | null {
    const region = all.filter(el => el.closest('[data-pad-default]'));
    const pool = region.length ? region : all;
    return pool.find(el => !isTextField(el) && !el.closest('[data-pad-nodefault]')) ?? pool[0] ?? null;
}

/** Where focus goes after a bumper or trigger switched a row of tabs: the first thing in what they now show. */
export function firstAfter(tablist: Element, scope: HTMLElement): HTMLElement | null {
    return firstOf(candidatesIn(scope).filter(el => tablist.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
}

// ---------- Tabs ----------

export function tabsOf(list: Element, scope: HTMLElement): HTMLElement[] {
    return [...list.querySelectorAll('[role="tab"]')].filter((t): t is HTMLElement => isAvailable(t, scope));
}

/** Tab rows in the layer, outermost first (the page's pivot, then one inside it). */
export function tablistsIn(scope: HTMLElement): Element[] {
    return [...scope.querySelectorAll('[role="tablist"]')].filter(list => tabsOf(list, scope).length > 1);
}

export function focusElement(el: HTMLElement, smooth = true) {
    // A row to read only takes focus once a controller lands on it, so clicking one stays just a click.
    if (el.hasAttribute('data-pad-stop') && !el.hasAttribute('tabindex')) el.tabIndex = -1;
    el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    reveal(el, smooth);
}

// ---------- Choosing the next element ----------

/*
 * Choosing what's next, the way Android TV's focus finder does it:
 *  - Something is a candidate when it lies past the current element's far
 *    edge, or overlaps it but sits in line with it and reaches further.
 *  - One in line with the current element (in its "beam": overlapping it
 *    across the direction) beats one that isn't, so a move keeps to its row
 *    or column.
 *  - Otherwise the nearest wins, by 13·along² + across²: the next row first,
 *    the one nearest sideways within it. (A settings row's switch, far to the
 *    right, still beats a control two rows down.)
 */

function inBeam(from: Box, to: Box, dir: Dir): boolean {
    return isVertical(dir)
        ? to.right > from.left && to.left < from.right
        : to.bottom > from.top && to.top < from.bottom;
}

/** Wholly past from's far edge going dir (give or take a pixel or two). */
function whollyAhead(from: Box, to: Box, dir: Dir): boolean {
    const TOL = 2;
    switch (dir) {
        case 'down': return to.top >= from.bottom - TOL;
        case 'up': return to.bottom <= from.top + TOL;
        case 'right': return to.left >= from.right - TOL;
        case 'left': return to.right <= from.left + TOL;
    }
}

function isCandidate(from: Box, to: Box, dir: Dir): boolean {
    if (whollyAhead(from, to, dir)) return true;
    // Overlapping: only something in line that carries on further that way.
    if (!inBeam(from, to, dir)) return false;
    switch (dir) {
        case 'down': return from.top < to.top && from.bottom < to.bottom;
        case 'up': return from.bottom > to.bottom && from.top > to.top;
        case 'right': return from.left < to.left && from.right < to.right;
        case 'left': return from.right > to.right && from.left > to.left;
    }
}

/** Gap from from's far edge to to's near edge, going dir. */
function along(from: Box, to: Box, dir: Dir): number {
    switch (dir) {
        case 'down': return Math.max(0, to.top - from.bottom);
        case 'up': return Math.max(0, from.top - to.bottom);
        case 'right': return Math.max(0, to.left - from.right);
        case 'left': return Math.max(0, from.left - to.right);
    }
}

/** Distance from from's far edge to to's far edge, going dir. */
function alongToFarEdge(from: Box, to: Box, dir: Dir): number {
    switch (dir) {
        case 'down': return Math.max(1, to.bottom - from.bottom);
        case 'up': return Math.max(1, from.top - to.top);
        case 'right': return Math.max(1, to.right - from.right);
        case 'left': return Math.max(1, from.left - to.left);
    }
}

function across(from: Box, to: Box, dir: Dir): number {
    return isVertical(dir)
        ? Math.abs((to.left + to.right) / 2 - (from.left + from.right) / 2)
        : Math.abs((to.top + to.bottom) / 2 - (from.top + from.bottom) / 2);
}

/** Whether a, being in line and b not, wins outright. */
function beamBeats(from: Box, a: Box, b: Box, dir: Dir): boolean {
    if (!inBeam(from, a, dir) || inBeam(from, b, dir)) return false;
    if (!whollyAhead(from, b, dir) || !isVertical(dir)) return true;
    // Going up or down, a row in line wins unless the other is all the way nearer.
    return along(from, a, dir) < alongToFarEdge(from, b, dir);
}

function isBetter(from: Box, a: Box, b: Box, dir: Dir): boolean {
    if (beamBeats(from, a, b, dir)) return true;
    if (beamBeats(from, b, a, dir)) return false;
    const score = (r: Box) => 13 * along(from, r, dir) ** 2 + across(from, r, dir) ** 2;
    return score(a) < score(b);
}

function nearest(from: Box, dir: Dir, pool: HTMLElement[], rects: Map<HTMLElement, DOMRect>, current: HTMLElement): HTMLElement | null {
    let best: HTMLElement | null = null;
    for (const el of pool) {
        if (el === current) continue;
        const r = rects.get(el)!;
        if (!isCandidate(from, r, dir)) continue;
        if (!best || isBetter(from, r, rects.get(best)!, dir)) best = el;
    }
    return best;
}

/** How far past the visible edge (going dir) a box starts; negative when it's on screen. */
function beyond(r: Box, view: Box, dir: Dir): number {
    switch (dir) {
        case 'down': return r.top - view.bottom;
        case 'up': return view.top - r.bottom;
        case 'right': return r.left - view.right;
        case 'left': return view.left - r.right;
    }
}

/** The top edge of a view for a move down from outside it, the bottom edge for a move up. */
const edgeOf = (view: Box, x: Box, dir: Dir): Box => {
    const y = dir === 'down' ? view.top : view.bottom;
    return { left: x.left, right: x.right, top: y, bottom: y };
};

/**
 * Where a move starts. After the right stick scrolled focus out of view, a
 * move up or down starts from the view's edge, so it lands on the first thing
 * showing rather than scrolling all the way back to where focus was.
 */
function startOf(current: HTMLElement, dir: Dir, scope: HTMLElement): { from: Box; atEdge: boolean } {
    const from = current.getBoundingClientRect();
    if (!isVertical(dir)) return { from, atEdge: false };
    const [scroller] = scrollChain(current, true, scope);
    const view = scroller ? restingView(scroller) : viewport();
    const atEdge = from.bottom <= view.top || from.top >= view.bottom;
    return { from: atEdge ? edgeOf(view, from, dir) : from, atEdge };
}

/** Whether el is in the main content, or current isn't: a long jump from the library's games shouldn't end on its search box. */
const sameRegion = (current: Element | null, el: Element) =>
    current?.closest('[data-pad-default]')?.contains(el) ?? true;

/**
 * Tells what's in a bar pinned over the page (the phone app bar). Those sit
 * there wherever the page is scrolled, so they'd always look nearest. The
 * page's own content comes first; they're reached once there's no more page
 * that way.
 */
function pinnedIn(scope: HTMLElement): (el: Element) => boolean {
    const pinned = new Map<Element, boolean>();
    return el => {
        const seen: Element[] = [];
        let result = false;
        for (let a: Element | null = el; a && a !== scope; a = a.parentElement) {
            const known = pinned.get(a);
            if (known !== undefined) { result = known; break; }
            seen.push(a);
            const position = getComputedStyle(a).position;
            if (position === 'fixed' || position === 'sticky') { result = true; break; }
        }
        for (const a of seen) pinned.set(a, result);
        return result;
    };
}

export type MovePlan =
    | { kind: 'focus'; target: HTMLElement }
    | { kind: 'scroll'; container: Element; by: number }
    | null;

/**
 * What a press of a direction does: focus the nearest element that way, or,
 * when the next one is a long way off (past text with nothing to press in
 * it), scroll toward it first so what's between can be read. Looks inside
 * the innermost scroller first and works outward, so a list is finished
 * before focus leaves it.
 */
export function planMove(current: HTMLElement, dir: Dir, scope: HTMLElement): MovePlan {
    const all = candidatesIn(scope);
    const rects = new Map(all.map(el => [el, el.getBoundingClientRect()]));
    const { from, atEdge } = startOf(current, dir, scope);
    const vertical = isVertical(dir);
    const isPinned = pinnedIn(scope);

    for (const scroller of scrollChain(current, vertical, scope)) {
        const view = restingView(scroller);
        const pool = isRoot(scroller) ? all.filter(el => !isPinned(el)) : all.filter(el => scroller.contains(el));
        const best = nearest(from, dir, atEdge ? pool.filter(el => sameRegion(current, el)) : pool, rects, current);
        const span = vertical ? view.bottom - view.top : view.right - view.left;
        const step = Math.max(80, span * 0.5);
        const canScroll = canScrollToward(scroller, dir);
        if (best) {
            if (!canScroll || beyond(rects.get(best)!, view, dir) <= step) return { kind: 'focus', target: best };
            return { kind: 'scroll', container: scroller, by: step };
        }
        if (canScroll) return { kind: 'scroll', container: scroller, by: step };
    }

    const best = nearest(from, dir, all, rects, current);
    return best ? { kind: 'focus', target: best } : null;
}

/** How much of a screenful paging moves by: a little of the last one stays, to keep your place. */
const PAGE_SHARE = 0.85;

/**
 * What a trigger does: focus moves a screenful up or down the scroller, to
 * whatever is nearest there, or to the last thing that way. Where there's
 * nothing to focus within reach, it scrolls a screenful instead.
 */
export function planPage(current: HTMLElement | null, dir: 'up' | 'down', scroller: Element, scope: HTMLElement): MovePlan {
    const view = restingView(scroller);
    const by = (view.bottom - view.top) * PAGE_SHARE;
    const inside = !!current && scroller.contains(current);
    const from = inside ? startOf(current, dir, scope).from : edgeOf(view, view, dir);
    const shift = dir === 'down' ? by : -by;
    const goal = { left: from.left, right: from.right, top: from.top + shift, bottom: from.bottom + shift };

    const isPinned = pinnedIn(scope);
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    let off = 0;
    for (const el of candidatesIn(scope)) {
        if (el === current || !scroller.contains(el) || (isRoot(scroller) && isPinned(el)) || !sameRegion(current, el)) continue;
        const r = el.getBoundingClientRect();
        if (!isCandidate(from, r, dir)) continue;
        const away = Math.abs(r.top - goal.top);
        const score = 13 * away ** 2 + across(goal, r, dir) ** 2;
        if (score < bestScore) { best = el; bestScore = score; off = away; }
    }
    const canScroll = canScrollToward(scroller, dir);
    if (best && (off <= by || !canScroll)) return { kind: 'focus', target: best };
    return canScroll ? { kind: 'scroll', container: scroller, by } : null;
}

// ---------- Acting on elements ----------

/** A quick dip, as a press with the pointer tilts the element. */
export function pulse(el: HTMLElement) {
    if (reducedMotion() || typeof el.animate !== 'function') return;
    el.animate(
        [{ transform: 'scale(0.96)' }, { transform: 'none' }],
        { duration: 240, easing: 'cubic-bezier(0.1, 0.9, 0.2, 1)' },
    );
}
