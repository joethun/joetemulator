interface Layout {
    /** The size of the whole picture. */
    size: readonly [width: number, height: number];
    /** The touch screen in it. */
    touch: readonly [left: number, top: number, right: number, bottom: number];
}

/** Azahar's screen layouts (its citra_layout_option), each as it is and with the screens swapped. */
const LAYOUTS: Record<string, readonly [Layout | null, Layout]> = {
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
    single_screen: [
        null,
        { size: [320, 240], touch: [0, 0, 320, 240] },
    ],
};

/**
 * Keep the core to its touch screen. It would take a press beside it for one where the
 * screen was last touched: bringing up the pause button on a phone takes such a press.
 * And a captured mouse could go on past the edges, where the core's cursor doesn't follow.
 * `option` gives the value of a core option. Returns a function that stops this.
 */
export function guardTouchScreen(canvas: HTMLCanvasElement, option: (key: string) => string | undefined): () => void {
    /** Where the touch screen is, from the canvas's corner. Null when it isn't shown. */
    const touchArea = () => {
        const layout = LAYOUTS[option('citra_layout_option') ?? '']?.[option('citra_swap_screen') === 'Bottom' ? 1 : 0];
        if (!layout) return null;
        const [width, height] = layout.size;
        const [left, top, right, bottom] = layout.touch;
        // The picture is as big as fits, in the middle, or at the top of a canvas that's taller than wide.
        const box = canvas.getBoundingClientRect();
        const scale = Math.min(box.width / width, box.height / height);
        const x = (box.width - width * scale) / 2;
        const y = box.width < box.height ? 0 : (box.height - height * scale) / 2;
        return { left: x + left * scale, top: y + top * scale, right: x + right * scale, bottom: y + bottom * scale };
    };

    const isBeside = (clientX: number, clientY: number): boolean => {
        const area = touchArea();
        if (!area) return false;
        const box = canvas.getBoundingClientRect();
        const x = clientX - box.left;
        const y = clientY - box.top;
        return x < area.left || x >= area.right || y < area.top || y >= area.bottom;
    };

    /** Where the core has the mouse, in device pixels from the canvas's corner. */
    let mouse = { x: 0, y: 0 };
    const onMouse = (e: MouseEvent): void => {
        const ratio = window.devicePixelRatio;
        if (document.pointerLockElement !== canvas) {
            const box = canvas.getBoundingClientRect();
            mouse = { x: (e.clientX - box.left) * ratio, y: (e.clientY - box.top) * ratio };
            if (e.type === 'mousedown' && isBeside(e.clientX, e.clientY)) e.stopImmediatePropagation();
            return;
        }
        // The core adds up a captured mouse's movements. Leave out what would take it off the
        // touch screen, or it would have to come all the way back before its cursor moves again.
        const area = touchArea();
        if (!area) return;
        const within = (at: number, from: number, to: number): number => Math.max(from * ratio, Math.min(to * ratio - 1, at));
        const next = {
            x: within(mouse.x + e.movementX, area.left, area.right),
            y: within(mouse.y + e.movementY, area.top, area.bottom),
        };
        Object.defineProperties(e, {
            movementX: { value: Math.round(next.x) - Math.round(mouse.x) },
            movementY: { value: Math.round(next.y) - Math.round(mouse.y) },
        });
        mouse = next;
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
    for (const type of ['mousemove', 'mousedown', 'mouseup'] as const) canvas.addEventListener(type, onMouse, how);
    canvas.addEventListener('touchstart', onTouch, how);
    canvas.addEventListener('touchmove', onTouch, how);
    return () => listeners.abort();
}
