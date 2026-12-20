import type { PointerEvent } from 'react';

/**
 * Metro's pressed-state "tilt": the element dips toward the point it was
 * pressed at, as if pushed in. Spread onto any pressable element:
 * `<button {...tilt}>`. Small targets tilt more than large tiles, as on the
 * phone. Writes the transform straight to the element so a press never
 * re-renders, which means the element must not animate `transform` itself.
 */
function press(e: PointerEvent<HTMLElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = e.currentTarget;
    if (el instanceof HTMLButtonElement && el.disabled) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    const max = Math.min(10, Math.max(3, 1400 / Math.max(r.width, r.height)));
    el.style.transition = 'transform 90ms ease-out';
    el.style.transform = `perspective(700px) rotateX(${(-y * max).toFixed(2)}deg) rotateY(${(x * max).toFixed(2)}deg) scale(0.975)`;
}

function release(e: PointerEvent<HTMLElement>) {
    const el = e.currentTarget;
    if (!el.style.transform) return;
    el.style.transition = 'transform 260ms cubic-bezier(0.1, 0.9, 0.2, 1)';
    el.style.transform = '';
}

export const tilt = {
    onPointerDown: press,
    onPointerUp: release,
    onPointerLeave: release,
    onPointerCancel: release,
};
