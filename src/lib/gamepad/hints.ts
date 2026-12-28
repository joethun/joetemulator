import { firstNavigable, isTextField, tablistsIn } from '@/lib/gamepad/focus';

export type HintButton = 'a' | 'b' | 'x' | 'y' | 'bumpers' | 'triggers' | 'start';
export interface Hint { button: HintButton; label: string }

/** The buttons that do something here, and what. */
export function hintsFor(scope: HTMLElement, focused: HTMLElement | null, scrolls: () => boolean): Hint[] {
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

/** Whether an element is under where the hints are shown. */
export function underHints(focused: HTMLElement | null): boolean {
    const bar = document.querySelector('[data-pad-hints]');
    if (!bar || !focused) return false;
    const a = bar.getBoundingClientRect();
    const b = focused.getBoundingClientRect();
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}
