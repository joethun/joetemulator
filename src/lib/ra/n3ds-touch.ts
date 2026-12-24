interface Layout {
    /** The size of the whole picture. */
    size: readonly [width: number, height: number];
    /** The touch screen in it. */
    touch: readonly [left: number, top: number, right: number, bottom: number];
}

/** Azahar's screen layouts (its citra_layout_option), each as it is and with the screens swapped. */
const LAYOUTS: Record<string, readonly [Layout, Layout]> = {
    default: [
        { size: [400, 480], touch: [40, 240, 360, 480] },
        { size: [400, 480], touch: [40, 0, 360, 240] },
    ],
    side_by_side: [
        { size: [720, 240], touch: [400, 0, 720, 240] },
        { size: [720, 240], touch: [0, 0, 320, 240] },
    ],
    large_screen: [
        { size: [480, 240], touch: [400, 180, 480, 240] },
        { size: [420, 240], touch: [0, 0, 320, 240] },
    ],
};

/**
 * Keep presses beside the touch screen from the core, which would take each for
 * one where the screen was last touched. Bringing up the pause button on a phone
 * takes such a press. `option` gives the value of a core option. Returns a
 * function that stops this.
 */
export function guardTouchScreen(canvas: HTMLCanvasElement, option: (key: string) => string | undefined): () => void {
    const isBeside = (x: number, y: number): boolean => {
        // With a single screen, the core only takes presses when it's the touch screen.
        const layout = LAYOUTS[option('citra_layout_option') ?? '']?.[option('citra_swap_screen') === 'Bottom' ? 1 : 0];
        if (!layout) return false;
        const [width, height] = layout.size;
        const [left, top, right, bottom] = layout.touch;
        // The picture is as big as fits, in the middle, or at the top of a canvas that's taller than wide.
        const box = canvas.getBoundingClientRect();
        const scale = Math.min(box.width / width, box.height / height);
        const above = box.width < box.height ? 0 : (box.height - height * scale) / 2;
        const atX = (x - box.left - (box.width - width * scale) / 2) / scale;
        const atY = (y - box.top - above) / scale;
        return atX < left || atX >= right || atY < top || atY >= bottom;
    };

    // While locked, the mouse moves the core's own cursor, which can't leave the touch screen.
    const onMouse = (e: MouseEvent): void => {
        if (document.pointerLockElement !== canvas && isBeside(e.clientX, e.clientY)) e.stopImmediatePropagation();
    };

    let ignored = false;
    const onTouch = (e: TouchEvent): void => {
        if (e.type === 'touchstart' && e.touches.length === 1) ignored = isBeside(e.touches[0].clientX, e.touches[0].clientY);
        if (!ignored) return;
        e.stopImmediatePropagation();
        // As the core does, so the browser doesn't follow up with a click.
        e.preventDefault();
    };

    const listeners = new AbortController();
    // Capturing, to come before the core's own.
    const how = { capture: true, passive: false, signal: listeners.signal };
    canvas.addEventListener('mousedown', onMouse, how);
    canvas.addEventListener('touchstart', onTouch, how);
    canvas.addEventListener('touchmove', onTouch, how);
    return () => listeners.abort();
}
