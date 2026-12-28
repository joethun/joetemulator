'use client';

import { useEffect, useEffectEvent, useRef, type RefObject } from 'react';

/** Stands in for the paused game's canvas once that changes size (going full screen, say), which wipes it. */
export function StoppedPicture({ canvasRef, getPicture }: {
    canvasRef: RefObject<HTMLCanvasElement | null>;
    getPicture: () => HTMLCanvasElement | null;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const show = useEffectEvent(() => {
        const picture = getPicture();
        if (!picture) return;
        // Where RetroArch draws it: in the middle, or on an upright screen, at the top.
        picture.className = 'w-full h-full object-contain portrait:object-top';
        ref.current?.replaceChildren(picture);
    });
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const { clientWidth, clientHeight } = canvas;
        const observer = new ResizeObserver(() => {
            if (canvas.clientWidth !== clientWidth || canvas.clientHeight !== clientHeight) show();
        });
        observer.observe(canvas);
        return () => observer.disconnect();
    }, [canvasRef]);
    return <div ref={ref} className="absolute inset-0 pointer-events-none empty:hidden" />;
}
