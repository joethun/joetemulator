// What scrolls around an element, and moving it. Mostly for controller navigation (focus.ts).

export type Dir = 'up' | 'down' | 'left' | 'right';

export const isVertical = (dir: Dir) => dir === 'up' || dir === 'down';

/** Room kept between a focused element and the edge it was scrolled to. The
 *  bottom leaves space for the button hints. */
const REVEAL_TOP = 56;
const REVEAL_BOTTOM = 88;

/**
 * How much of the bottom of the window is covered by bars pinned there (the
 * phone app bar, marked data-pad-bar, and the button hints), so the page is
 * scrolled to show a focused element above them.
 */
function coveredBottom(): number {
    const h = window.innerHeight;
    let top = h;
    for (const el of document.querySelectorAll('[data-pad-hints], [data-pad-bar]')) {
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.bottom >= h - 160) top = Math.min(top, r.top);
    }
    return h - top;
}

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type Box = { left: number; top: number; right: number; bottom: number };

export const isRoot = (el: Element) => el === document.scrollingElement;

export function viewport(): Box {
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
}

/** The part of a scroller that's on screen. */
function viewOf(el: Element): Box {
    if (isRoot(el)) return viewport();
    const r = el.getBoundingClientRect();
    const v = viewport();
    return { left: Math.max(r.left, v.left), top: Math.max(r.top, v.top), right: Math.min(r.right, v.right), bottom: Math.min(r.bottom, v.bottom) };
}

function rootScrolls(vertical: boolean): boolean {
    const style = getComputedStyle(document.documentElement);
    const overflow = vertical ? style.overflowY : style.overflowX;
    return overflow !== 'hidden' && overflow !== 'clip';
}

const overflows = (el: Element, vertical: boolean) =>
    (vertical ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1);

/** Whether el is a scroll box with something to scroll to. */
function isScroller(el: Element, vertical: boolean): boolean {
    if (!overflows(el, vertical)) return false;
    const style = getComputedStyle(el);
    const overflow = vertical ? style.overflowY : style.overflowX;
    return overflow === 'auto' || overflow === 'scroll';
}

/**
 * Scrollers around el on one axis, innermost first, that are inside scope.
 * The window comes last, and only for the page itself: a fixed panel doesn't
 * move with it.
 */
export function scrollChain(el: Element, vertical: boolean, scope: HTMLElement): Element[] {
    const chain: Element[] = [];
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
        if (!scope.contains(a)) break;
        if (isScroller(a, vertical)) chain.push(a);
        if (getComputedStyle(a).position === 'fixed') return chain;
    }
    const root = document.scrollingElement;
    if (scope === document.body && root && rootScrolls(vertical)) chain.push(root);
    return chain;
}

export function canScrollToward(el: Element, dir: Dir): boolean {
    switch (dir) {
        case 'down': return restingTop(el) + el.clientHeight < el.scrollHeight - 1;
        case 'up': return restingTop(el) > 1;
        case 'right': return el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
        case 'left': return el.scrollLeft > 1;
    }
}

/**
 * Scrollers on their way somewhere: where each has got to, and where it's
 * going. The browser's own smooth scroll starts again from a standstill each
 * time it's given a new place to go, so with a direction held it falls behind
 * the focus it's meant to show. These keep their pace instead, moved a frame
 * at a time by stepGlides.
 */
const glides = new Map<Element, { at: number; to: number }>();

/** About how long a glide takes to cover two thirds of what's left, in seconds. */
const GLIDE_S = 0.07;

/** Where el will be scrolled to once it stops moving. */
const restingTop = (el: Element) => glides.get(el)?.to ?? el.scrollTop;

function scrollToTop(el: Element, top: number, smooth: boolean) {
    const to = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
    if (smooth && !reducedMotion()) {
        glides.set(el, { at: glides.get(el)?.at ?? el.scrollTop, to });
        return;
    }
    glides.delete(el);
    el.scrollTo({ top: to, behavior: 'instant' });
}

/** Move every glide on by dt seconds. */
export function stepGlides(dt: number) {
    for (const [el, glide] of glides) {
        // Gone, or something else scrolled it: leave it be.
        if (!el.isConnected || Math.abs(el.scrollTop - glide.at) > 2) { glides.delete(el); continue; }
        glide.at += (glide.to - glide.at) * (1 - Math.exp(-dt / GLIDE_S));
        if (Math.abs(glide.to - glide.at) < 1) {
            glide.at = glide.to;
            glides.delete(el);
        }
        el.scrollTo({ top: glide.at, behavior: 'instant' });
    }
}

/** Stop where things are: the right stick, or the mouse, has taken over. */
export function stopGlides() {
    glides.clear();
}

export function scrollStep(el: Element, dir: Dir, by: number) {
    const sign = dir === 'down' || dir === 'right' ? 1 : -1;
    if (isVertical(dir)) scrollToTop(el, restingTop(el) + sign * by, true);
    else el.scrollBy({ left: sign * by, behavior: reducedMotion() ? 'instant' : 'smooth' });
}

/**
 * Scroll what el is in so that el is in the middle. Vertical only, unlike
 * scrollIntoView: when el is still sliding in from the side, that follows it
 * there, and everything jumps back once it has arrived.
 */
export function center(el: Element) {
    const [scroller] = scrollChain(el, true, document.body);
    if (!scroller) return;
    const rect = el.getBoundingClientRect();
    const view = viewOf(scroller);
    scrollToTop(scroller, scroller.scrollTop + (rect.top + rect.bottom - view.top - view.bottom) / 2, false);
}

/**
 * Scroll el's scrollers just enough that el sits clear of their top and
 * bottom edges. Vertical only: the page hides sideways overflow, and a
 * sideways scroll there could never be undone.
 */
export function reveal(el: HTMLElement, smooth: boolean) {
    let rect = el.getBoundingClientRect();
    // The chain stops at a fixed layer, so a panel never scrolls the page behind it.
    for (const scroller of scrollChain(el, true, document.body)) {
        const view = viewOf(scroller);
        const room = view.bottom - view.top - rect.height;
        const wantBottom = isRoot(scroller) ? Math.max(REVEAL_BOTTOM, coveredBottom() + 16) : REVEAL_BOTTOM;
        const top = Math.min(REVEAL_TOP, Math.max(0, room / 2));
        const bottom = Math.min(wantBottom, Math.max(0, room - top));
        let delta = 0;
        if (rect.top < view.top + top) delta = rect.top - (view.top + top);
        else if (rect.bottom > view.bottom - bottom) delta = rect.bottom - (view.bottom - bottom);
        // In view already: a glide that would carry it out again stops.
        if (!delta) { glides.delete(scroller); continue; }
        scrollToTop(scroller, scroller.scrollTop + delta, smooth);
        rect = new DOMRect(rect.x, rect.y - delta, rect.width, rect.height);
    }
}

/** The scroller the right stick and the triggers move: the one around focus, else the biggest in the layer. */
export function scrollTargetFor(scope: HTMLElement, from: Element | null, vertical: boolean): Element | null {
    // The window counts as around everything on the page, but on a page that
    // fits the screen (a game's, say) it's a list inside that scrolls.
    const around = scrollChain(from ?? scope, vertical, scope).find(el => overflows(el, vertical));
    if (around) return around;
    let best: Element | null = null;
    let area = 0;
    // What's inside a scroller is smaller than it is, so there's no need to look there.
    const visit = (parent: Element) => {
        for (const el of parent.children) {
            if (!isScroller(el, vertical)) { visit(el); continue; }
            const r = el.getBoundingClientRect();
            if (r.width * r.height > area) { best = el; area = r.width * r.height; }
        }
    };
    if (isScroller(scope, vertical) && scope !== document.body) return scope;
    visit(scope);
    return best;
}

/** The part of a scroller that will be on screen once it stops moving, as places on screen now. */
export function restingView(scroller: Element): Box {
    const view = viewOf(scroller);
    const toGo = restingTop(scroller) - scroller.scrollTop;
    return { ...view, top: view.top + toGo, bottom: view.bottom + toGo };
}
